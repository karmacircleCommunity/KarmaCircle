import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const USER_TYPES = ["individual", "organization"] as const;

export type UserType = (typeof USER_TYPES)[number];

export interface UserAddress {
  line1?: string;
  line2?: string;
  city?: string;
  state?: string;
  country?: string;
  pincode?: string;
}

/**
 * Every login, individuals and organizations alike, told apart by
 * `userType`. An organization's public record lives in its own table
 * (organizations/organization.model.ts).
 */
export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userType: text("user_type", { enum: USER_TYPES })
      .notNull()
      .default("individual"),
    // Unique in the database (DB-6), so two signups racing for the same name
    // cannot both succeed. generateUniqueUsername still picks a free name first;
    // if the race is lost anyway, the error handler answers 409.
    userName: text("user_name").notNull().unique(),
    name: text("name"),
    email: text("email").notNull().unique(),
    phone: text("phone"),
    profilePicture: text("profile_picture"),
    bannerPicture: text("banner_picture"),
    password: text("password").notNull(),
    description: text("description"),
    address: jsonb("address").$type<UserAddress>(),
    hasCompletedProfile: boolean("has_completed_profile")
      .notNull()
      .default(false),
    /**
     * Bumped on logout and on password change to revoke every JWT issued
     * before that point (auth.service.ts's signToken, middleware/auth.ts).
     * Never returned to a client.
     */
    tokenVersion: integer("token_version").notNull().default(0),
    /**
     * SHA-256 hash of the single-use, 1-hour forgot-password token; the raw
     * token only ever exists in the emailed link. Cleared by any successful
     * password change. Never returned to a client.
     */
    resetPasswordToken: text("reset_password_token"),
    resetPasswordExpires: timestamp("reset_password_expires", {
      withTimezone: true,
    }),
    /** Gives the list endpoints a stable order. Not part of any response. */
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // An address is one account however it is capitalised: invitations match
    // addresses that way, so a second spelling could use someone else's. The
    // exact unique constraint stays, because foreign keys point at it.
    uniqueIndex("users_email_lower_unique").on(sql`lower(${table.email})`),
    check(
      "users_user_type_check",
      sql`${table.userType} in ('individual', 'organization')`,
    ),
    index("users_user_type_created_at_idx").on(
      table.userType,
      table.createdAt,
      table.id,
    ),
    index("users_created_at_idx").on(table.createdAt, table.id),
    index("users_reset_password_token_idx").on(table.resetPasswordToken),
  ],
);

/** A user as services pass it around: unset fields are absent, not `null`. */
export interface IUser {
  id: string;
  userType: UserType;
  userName: string;
  name?: string;
  email: string;
  phone?: string;
  profilePicture?: string;
  bannerPicture?: string;
  password: string;
  description?: string;
  address?: UserAddress;
  config: { hasCompletedProfile: boolean };
  tokenVersion: number;
  resetPasswordToken?: string;
  resetPasswordExpires?: Date;
}

/**
 * Anything other than exactly "organization" is an individual, so an absent or
 * unknown value from a client still produces a normal account.
 */
export function toUserType(value: unknown): UserType {
  return value === "organization" ? "organization" : "individual";
}
