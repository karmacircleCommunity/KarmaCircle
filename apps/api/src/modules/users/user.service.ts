import { randomUUID } from "crypto";
import { SQL, and, asc, count, eq, gt, sql } from "drizzle-orm";
import { DbExecutor, db } from "../../config/database";
import { withoutNulls } from "../../db/rows";
import { IUser, UserType, users } from "./user.model";
import { CompleteProfileInput, UpdateProfileInput } from "./user.validation";

interface Page<T> {
  data: T[];
  total: number;
}

type UserRow = typeof users.$inferSelect;

function toUser(row: UserRow): IUser {
  const { createdAt: _createdAt, hasCompletedProfile, address, ...rest } = row;
  return {
    ...withoutNulls(rest),
    ...(address && Object.keys(address).length > 0 ? { address } : {}),
    config: { hasCompletedProfile },
  };
}

/** The user without credentials or session fields, and without its id. */
export function sanitize(user: IUser) {
  const {
    id: _id,
    password: _password,
    tokenVersion: _tokenVersion,
    resetPasswordToken: _resetPasswordToken,
    resetPasswordExpires: _resetPasswordExpires,
    ...rest
  } = user;
  return rest;
}

/** The shape the lookup and list routes return: `sanitize` plus `_id`. */
export function toPublicUser(user: IUser) {
  return { _id: user.id, ...sanitize(user) };
}

export async function generateUniqueUsername(email: string): Promise<string> {
  let userName = email.split("@")[0];

  while (await findByUsername(userName)) {
    userName = `${email.split("@")[0]}${Math.floor(Math.random() * 10000)}`;
  }

  return userName;
}

async function findOne(where: SQL | undefined): Promise<IUser | null> {
  const [row] = await db.select().from(users).where(where).limit(1);
  return row ? toUser(row) : null;
}

/** Includes the password hash: for the API's own use, never a response. */
export async function findByEmail(email: string) {
  return findOne(eq(users.email, email));
}

export async function findByUsername(userName: string) {
  const user = await findOne(eq(users.userName, userName));
  return user && toPublicUser(user);
}

/** The one read `requireAuth` makes. `null` when there is no such account. */
export async function findTokenVersion(email: string): Promise<number | null> {
  const [row] = await db
    .select({ tokenVersion: users.tokenVersion })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  return row?.tokenVersion ?? null;
}

async function findPage(
  where: SQL | undefined,
  pagination: { skip: number; limit: number },
): Promise<Page<ReturnType<typeof toPublicUser>>> {
  const [rows, [{ total }]] = await Promise.all([
    db
      .select()
      .from(users)
      .where(where)
      .orderBy(asc(users.createdAt), asc(users.id))
      .offset(pagination.skip)
      .limit(pagination.limit),
    db.select({ total: count() }).from(users).where(where),
  ]);
  return { data: rows.map((row) => toPublicUser(toUser(row))), total };
}

export async function findByType(
  userType: UserType,
  pagination: { skip: number; limit: number },
) {
  return findPage(eq(users.userType, userType), pagination);
}

export async function findIndividuals(pagination: {
  skip: number;
  limit: number;
}) {
  return findByType("individual", pagination);
}

export async function findAll(pagination: { skip: number; limit: number }) {
  return findPage(undefined, pagination);
}

export async function createUser(
  values: typeof users.$inferInsert,
  executor: DbExecutor = db,
): Promise<IUser> {
  const [row] = await executor.insert(users).values(values).returning();
  return toUser(row);
}

/**
 * `coverImage` is the field name both frontend profile forms send; the account
 * calls that image `bannerPicture`. Translate it here so the request boundary
 * can use the frontend's name. See user.validation.ts's updateProfileSchema.
 */
function toUserUpdate(data: UpdateProfileInput) {
  const { coverImage, ...rest } = data;
  return {
    ...rest,
    ...(coverImage !== undefined && { bannerPicture: coverImage }),
  };
}

async function update(
  email: string,
  values: Partial<typeof users.$inferInsert>,
) {
  // An empty body changes nothing, and SQL has no empty `set`.
  if (Object.values(values).every((value) => value === undefined)) {
    const user = await findByEmail(email);
    return user && toPublicUser(user);
  }

  const [row] = await db
    .update(users)
    .set(values)
    .where(eq(users.email, email))
    .returning();
  return row ? toPublicUser(toUser(row)) : null;
}

export async function updateProfile(email: string, data: UpdateProfileInput) {
  return update(email, toUserUpdate(data));
}

/**
 * PATCH /user/complete: the same fields as updateProfile, but always marks the
 * profile complete server-side, whatever the client's body claims (see
 * completeProfileSchema). The server owns this invariant, not the caller.
 */
export async function completeProfile(
  email: string,
  data: CompleteProfileInput,
) {
  return update(email, { ...toUserUpdate(data), hasCompletedProfile: true });
}

const nextTokenVersion = sql`${users.tokenVersion} + 1`;

export async function bumpTokenVersion(email: string): Promise<void> {
  await db
    .update(users)
    .set({ tokenVersion: nextTokenVersion })
    .where(eq(users.email, email));
}

/**
 * A new password ends every session and drops any unused reset token, so
 * neither outlives the password it was issued under.
 */
const newPasswordValues = (passwordHash: string) => ({
  password: passwordHash,
  tokenVersion: nextTokenVersion,
  resetPasswordToken: null,
  resetPasswordExpires: null,
});

export async function setPassword(
  id: string,
  passwordHash: string,
): Promise<void> {
  await db
    .update(users)
    .set(newPasswordValues(passwordHash))
    .where(eq(users.id, id));
}

export async function setResetToken(
  id: string,
  tokenHash: string,
  expires: Date,
): Promise<void> {
  await db
    .update(users)
    .set({ resetPasswordToken: tokenHash, resetPasswordExpires: expires })
    .where(eq(users.id, id));
}

const liveResetToken = (tokenHash: string) =>
  and(
    eq(users.resetPasswordToken, tokenHash),
    gt(users.resetPasswordExpires, new Date()),
  );

export async function findByResetToken(tokenHash: string) {
  return findOne(liveResetToken(tokenHash));
}

/**
 * Sets the password only if the reset token is still unused and unexpired, in
 * one statement, so a link cannot be spent twice. `null` if it was not.
 */
export async function consumeResetToken(
  tokenHash: string,
  passwordHash: string,
): Promise<{ email: string } | null> {
  const [row] = await db
    .update(users)
    .set(newPasswordValues(passwordHash))
    .where(liveResetToken(tokenHash))
    .returning({ email: users.email });
  return row ?? null;
}

/** Appends one product to the account's cart. `false` if there is no account. */
export async function addCartItem(
  email: string,
  productId: string,
): Promise<boolean> {
  const entry = JSON.stringify([{ _id: randomUUID(), id: productId }]);
  const updated = await db
    .update(users)
    .set({ cart: sql`${users.cart} || ${entry}::jsonb` })
    .where(eq(users.email, email))
    .returning({ id: users.id });
  return updated.length === 1;
}
