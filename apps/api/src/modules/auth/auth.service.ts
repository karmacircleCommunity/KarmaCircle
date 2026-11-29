import bcrypt from "bcryptjs";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { db } from "../../config/database";
import { env } from "../../config/env";
import { logger } from "../../config/logger";
import {
  renderOrganizationSetupReminder,
  sendPasswordResetEmail,
} from "../../config/mailer";
import { STATUS_CODE, STATUS_MESSAGE } from "../../constants/http-status";
import { DAILY_LIMITS, spendDailyBudget } from "../../middleware/budget";
import { AppError } from "../../middleware/error-handler";
import { enqueueEmail, wakeWorker } from "../jobs/job.service";
import * as organizationService from "../organizations/organization.service";
import { IUser, toUserType } from "../users/user.model";
import * as userService from "../users/user.service";
import { THIRTY_DAYS_MS } from "./auth.cookies";
import { SignupInput } from "./auth.validation";

const SALT_ROUNDS = 10;

const SIGNUP_PROFILE_FIELDS = [
  "name",
  "phone",
  "description",
  "address",
  "profilePicture",
  "bannerPicture",
] as const;

type SignupProfile = {
  [K in (typeof SIGNUP_PROFILE_FIELDS)[number]]?: NonNullable<SignupInput[K]>;
};

// How long a forgot-password link stays valid, counted from the moment
// requestPasswordReset issues it — not tied to THIRTY_DAYS_MS (the
// session/cookie lifetime), a deliberately much shorter window since this
// token alone is enough to take over the account.
const RESET_TOKEN_EXPIRY_MS = 60 * 60 * 1000;
// One reset email per account in this time, so nobody's inbox can be flooded.
const RESET_EMAIL_COOLDOWN_MS = 10 * 60 * 1000;

/**
 * The raw token is what's emailed and never stored — only its hash lives
 * on the user row (same reasoning as storing a password hash, not
 * the password: a DB read/leak alone shouldn't be enough to reset anyone's
 * account).
 */
function hashResetToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

interface TokenPayload {
  User: { id: string };
  tokenVersion: number;
}

export function signToken(email: string, tokenVersion: number): string {
  return jwt.sign({ User: { id: email }, tokenVersion }, env.JWT_SECRET, {
    expiresIn: THIRTY_DAYS_MS / 1000,
  });
}

/**
 * Decodes a Token cookie without throwing — used by logout, which must
 * always succeed and clear cookies even if the token it's holding is
 * missing, expired, or otherwise garbage. requireAuth (src/middleware/auth.ts)
 * has its own stricter decode + tokenVersion check for actually gating a
 * protected route; this is deliberately looser, for a "best-effort, who
 * was this" read on the way out rather than an access check on the way in.
 */
export function verifyTokenLoosely(
  token: string | undefined,
): { email: string } | null {
  if (!token) {
    return null;
  }

  try {
    const decoded = jwt.verify(token, env.JWT_SECRET) as TokenPayload;
    return { email: decoded.User.id };
  } catch {
    return null;
  }
}

export async function bumpTokenVersion(email: string): Promise<void> {
  await userService.bumpTokenVersion(email);
}

export async function signup(
  input: SignupInput,
): Promise<{ token: string; user: unknown }> {
  const { email, userType, password, ...rest } = input;
  // The signup schema is `.passthrough()` (the forms send a varying set of
  // profile fields), so `rest` is client-controlled. Only these fields may
  // reach the database: spreading it wholesale let a caller set tokenVersion,
  // resetPasswordToken/Expires, cart, and config.hasCompletedProfile.
  const profile: SignupProfile = Object.fromEntries(
    SIGNUP_PROFILE_FIELDS.flatMap((key) =>
      rest[key] === undefined ? [] : [[key, rest[key]]],
    ),
  );

  const existingUser = await userService.findByEmail(email);
  if (existingUser) {
    throw new AppError(
      STATUS_CODE.CONFLICT,
      STATUS_MESSAGE.USER_ALREADY_EXISTS,
    );
  }

  const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);
  const userName = await userService.generateUniqueUsername(email);
  const accountType = toUserType(userType);

  // An organization signup creates two rows, not one: the login, and the
  // organization's own (empty, draft) record it will fill in before anyone can
  // see it. Both or neither. Individuals get no such record. See
  // modules/organizations/organization.model.ts.
  const newUser = await db.transaction(async (tx) => {
    const user = await userService.createUser(
      {
        ...profile,
        userType: accountType,
        userName,
        email,
        password: hashedPassword,
      },
      tx,
    );

    if (accountType === "organization") {
      await organizationService.createForOwner(
        {
          ownerEmail: email,
          handle: userName,
          name: profile.name?.trim() || userName,
        },
        tx,
      );
      // A new organization can host events straight away, so this email is the
      // nudge to finish its details. Queued with the account itself.
      if (
        await spendDailyBudget(
          tx,
          "mail-setup-reminder",
          DAILY_LIMITS.setupReminders,
        )
      ) {
        await enqueueEmail(tx, [
          renderOrganizationSetupReminder(email, profile.name ?? ""),
        ]);
      }
    }

    return user;
  });
  if (accountType === "organization") await wakeWorker();

  return {
    token: signToken(email, newUser.tokenVersion),
    user: userService.sanitize(newUser),
  };
}

export async function signin(
  email: string,
  password: string,
): Promise<{ token: string; user: unknown }> {
  const existingUser = await userService.findByEmail(email);

  if (!existingUser) {
    throw new AppError(
      STATUS_CODE.UNAUTHORIZED,
      STATUS_MESSAGE.INVALID_CREDENTIALS,
    );
  }

  const validPassword = await bcrypt.compare(password, existingUser.password);
  if (!validPassword) {
    throw new AppError(
      STATUS_CODE.UNAUTHORIZED,
      STATUS_MESSAGE.INVALID_CREDENTIALS,
    );
  }

  return {
    token: signToken(existingUser.email, existingUser.tokenVersion),
    user: userService.sanitize(existingUser),
  };
}

export async function updatePassword(
  email: string,
  oldPassword: string,
  newPassword: string,
): Promise<void> {
  const existingUser = await userService.findByEmail(email);
  if (!existingUser) {
    throw new AppError(STATUS_CODE.NOT_FOUND, STATUS_MESSAGE.USER_NOT_FOUND);
  }

  const validPassword = await bcrypt.compare(
    oldPassword,
    existingUser.password,
  );
  if (!validPassword) {
    throw new AppError(STATUS_CODE.UNAUTHORIZED, STATUS_MESSAGE.USER_NOT_FOUND);
  }

  // Also ends every session on this account (including whichever one made this
  // call, since this endpoint isn't tied to the caller's own cookie) and drops
  // any unused forgot-password token. See userService.setPassword.
  await userService.setPassword(
    existingUser.id,
    await bcrypt.hash(newPassword, SALT_ROUNDS),
  );
}

export async function emailExists(email: string): Promise<boolean> {
  const existingUser = await userService.findByEmail(email);
  return existingUser !== null;
}

/**
 * Issues a forgot-password link for `email` and passes it to the mailer,
 * if — and only silently if not — an account with that email exists.
 * Production delivers it; development and test capture it locally.
 * Always resolves the same way either way (no thrown/returned signal distinguishing
 * "sent" from "no such account") so the caller (authController.forgotPassword)
 * can respond with one generic message regardless; see known-issues.md for
 * why this doesn't newly leak account existence (GET /auth/check-email
 * already answers that question directly, for a different purpose).
 */
export async function requestPasswordReset(email: string): Promise<void> {
  const existingUser = await userService.findByEmail(email);
  if (!existingUser) {
    return;
  }

  // Both limits answer like a success: the caller learns nothing about the
  // account. A recent link is still valid, so nothing new is needed.
  const issuedAt = existingUser.resetPasswordExpires
    ? existingUser.resetPasswordExpires.getTime() - RESET_TOKEN_EXPIRY_MS
    : 0;
  if (Date.now() - issuedAt < RESET_EMAIL_COOLDOWN_MS) {
    return;
  }
  if (
    !(await spendDailyBudget(
      db,
      "mail-password-reset",
      DAILY_LIMITS.passwordResets,
    ))
  ) {
    logger.warn("Daily password reset email cap reached");
    return;
  }

  const rawToken = crypto.randomBytes(32).toString("hex");
  await userService.setResetToken(
    existingUser.id,
    hashResetToken(rawToken),
    new Date(Date.now() + RESET_TOKEN_EXPIRY_MS),
  );

  const resetUrl = `${env.ORIGIN_URL}/auth/reset-password/${rawToken}`;
  await sendPasswordResetEmail(existingUser.email, resetUrl);
}

export async function resetPassword(
  rawToken: string,
  newPassword: string,
): Promise<string> {
  const invalid = new AppError(
    STATUS_CODE.BAD_REQUEST,
    STATUS_MESSAGE.INVALID_RESET_TOKEN,
  );
  const tokenHash = hashResetToken(rawToken);

  // Checked first so a bad link costs no password hashing.
  if (!(await userService.findByResetToken(tokenHash))) {
    throw invalid;
  }

  // Single-use: the same statement that sets the password clears the token, and
  // ends every existing session.
  const account = await userService.consumeResetToken(
    tokenHash,
    await bcrypt.hash(newPassword, SALT_ROUNDS),
  );
  if (!account) {
    throw invalid;
  }

  // Handed back to the controller so it can tell the frontend which
  // account this was, letting `/auth/signin` open straight to the
  // password field instead of asking for the email a second time — the
  // token itself is opaque to the caller, so there's no other way for it
  // to know.
  return account.email;
}

export async function findOrCreateGoogleUser(params: {
  email: string;
  name?: string;
  userType?: string;
}): Promise<IUser> {
  const { email, name, userType } = params;

  const existingUser = await userService.findByEmail(email);
  if (existingUser) {
    return existingUser;
  }

  const userName = await userService.generateUniqueUsername(email);
  const randomPassword = await bcrypt.hash(
    crypto.randomBytes(20).toString("hex"),
    SALT_ROUNDS,
  );

  return userService.createUser({
    userType: toUserType(userType),
    email,
    name,
    userName,
    password: randomPassword,
  });
}
