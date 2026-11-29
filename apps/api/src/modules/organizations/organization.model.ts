import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "../users/user.model";
import { OrganizationDomain, OrganizationTag } from "./organization.taxonomy";

/**
 * An organization's own record, in its own table, separate from the `users`
 * row that logs in on its behalf.
 *
 * Why separate, when signup still creates exactly one login and that login
 * *is* the organization today: an organization grows fields a person never
 * has (tag, domains, team size, funds, verification) and, later, affiliated
 * members. Keeping those on `users` would bloat every individual's row or
 * force a migration the day affiliates ship. `ownerEmail` plus the (initially
 * one-entry) `members` list are that future, pre-wired: an affiliate accepting
 * an invite becomes an entry in `members`, and nothing else has to move.
 */
export const ORGANIZATION_STATUS = {
  Draft: "draft",
  Live: "live",
  Suspended: "suspended",
} as const;

export type OrganizationStatus =
  (typeof ORGANIZATION_STATUS)[keyof typeof ORGANIZATION_STATUS];

export const MEMBER_ROLE = {
  Owner: "owner",
  Admin: "admin",
  Editor: "editor",
} as const;

export type MemberRole = (typeof MEMBER_ROLE)[keyof typeof MEMBER_ROLE];

export interface IOrganizationMember {
  email: string;
  role: MemberRole;
  /** ISO 8601, as stored and as returned. */
  addedAt: string;
}

/**
 * A public-facing leader/team member, deliberately a *different* list from
 * `members` above. `members` is the private, email-keyed permissions list (who
 * can edit this record); this is who a visitor sees on the profile ("Our
 * team"). Conflating the two would mean either exposing every editor's email on
 * a public page, or gating "who leads us" behind having a platform login,
 * neither of which is what either feature needs.
 */
export interface IOrganizationLeader {
  name: string;
  title: string;
  photo?: string;
  bio?: string;
}

export interface IOrganizationSocialLinks {
  instagram?: string;
  facebook?: string;
  twitter?: string;
  linkedin?: string;
  youtube?: string;
}

/** `tag` and `domains` are limited to the taxonomy by the request schema. */
export const organizations = pgTable(
  "organizations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    handle: text("handle").notNull().unique(),
    name: text("name").notNull(),
    /**
     * The account that owns this organization, keyed by email because that is
     * what a verified JWT carries (`req.auth.email`), so every ownership check
     * is a direct lookup.
     */
    ownerEmail: text("owner_email")
      .notNull()
      .references(() => users.email, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    tag: text("tag").$type<OrganizationTag>(),
    domains: text("domains")
      .array()
      .$type<OrganizationDomain[]>()
      .notNull()
      .default(sql`'{}'::text[]`),
    description: text("description"),
    teamSize: integer("team_size"),
    city: text("city"),
    state: text("state"),
    address: text("address"),
    /** A pasted `<iframe>` embed src, same convention as an event's. */
    mapIframe: text("map_iframe"),
    website: text("website"),
    contactEmail: text("contact_email"),
    contactPhone: text("contact_phone"),
    logo: text("logo"),
    cover: text("cover"),
    gallery: text("gallery")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    socialLinks: jsonb("social_links")
      .$type<IOrganizationSocialLinks>()
      .notNull()
      .default({}),
    leadership: jsonb("leadership")
      .$type<IOrganizationLeader[]>()
      .notNull()
      .default([]),
    /**
     * Whether this organization accepts direct payments through the platform's
     * own Razorpay integration (the `payments` module). Off by default: an
     * organization opts in rather than every live profile growing a "Support"
     * button.
     */
    sponsorshipEnabled: boolean("sponsorship_enabled").notNull().default(false),
    /**
     * Typed in by the organization, and labelled as such everywhere it is
     * rendered. Once donations run through the platform the counted figure
     * becomes the headline and this stays as the pre-platform history, which
     * is why it is deliberately not named `totalRaised`.
     */
    fundsRaised: doublePrecision("funds_raised"),
    fundsGoal: doublePrecision("funds_goal"),
    /**
     * The counted figure `fundsRaised` is explicitly not: the sum, in paise,
     * of every order that has cleared Razorpay's signature check for this
     * organization. Written in exactly one place, after that check passes
     * (`payment.service.ts#verifySponsorshipPayment`), never from anything the
     * client sends. Paise, so no rounding happens until it is displayed.
     */
    raisedViaPlatformPaise: bigint("raised_via_platform_paise", {
      mode: "number",
    })
      .notNull()
      .default(0),
    followers: integer("followers").notNull().default(0),
    status: text("status", {
      enum: ["draft", "live", "suspended"],
    })
      .notNull()
      .default(ORGANIZATION_STATUS.Draft),
    /** Set by platform admins only, never through the organization's routes. */
    verified: boolean("verified").notNull().default(false),
    members: jsonb("members")
      .$type<IOrganizationMember[]>()
      .notNull()
      .default([]),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("organizations_owner_email_idx").on(table.ownerEmail),
    // The directory: live organizations in its own sort order.
    index("organizations_directory_idx").on(
      table.status,
      table.sponsorshipEnabled.desc(),
      table.verified.desc(),
      table.createdAt.desc(),
      table.id.desc(),
    ),
    check(
      "organizations_status_check",
      sql`${table.status} in ('draft', 'live', 'suspended')`,
    ),
    check("organizations_team_size_check", sql`${table.teamSize} >= 1`),
    check("organizations_funds_raised_check", sql`${table.fundsRaised} >= 0`),
    check("organizations_funds_goal_check", sql`${table.fundsGoal} >= 0`),
    check(
      "organizations_raised_via_platform_check",
      sql`${table.raisedViaPlatformPaise} >= 0`,
    ),
  ],
);

export const organizationFollows = pgTable(
  "organization_follows",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationHandle: text("organization_handle")
      .notNull()
      .references(() => organizations.handle, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    followerEmail: text("follower_email")
      .notNull()
      .references(() => users.email, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("organization_follows_handle_email_unique").on(
      table.organizationHandle,
      table.followerEmail,
    ),
    index("organization_follows_email_created_at_idx").on(
      table.followerEmail,
      table.createdAt.desc(),
    ),
    index("organization_follows_handle_created_at_idx").on(
      table.organizationHandle,
      table.createdAt.desc(),
    ),
  ],
);

/** Raw profile views, kept for one year (organization.service.ts). */
export const organizationAnalyticsEvents = pgTable(
  "organization_analytics_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationHandle: text("organization_handle")
      .notNull()
      .references(() => organizations.handle, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    eventType: text("event_type", { enum: ["profile_view"] }).notNull(),
    isDemo: boolean("is_demo").notNull().default(false),
    /**
     * Set only on seeded rows, so a reseed updates instead of duplicating.
     * Unique when present: PostgreSQL lets any number of rows leave it empty.
     */
    demoKey: text("demo_key").unique(),
    occurredAt: timestamp("occurred_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("organization_analytics_handle_occurred_at_idx").on(
      table.organizationHandle,
      table.occurredAt.desc(),
      // Lets the dashboard totals be counted from the index alone.
      table.isDemo,
    ),
    index("organization_analytics_occurred_at_idx").on(table.occurredAt),
    check(
      "organization_analytics_event_type_check",
      sql`${table.eventType} in ('profile_view')`,
    ),
  ],
);

/**
 * Profile views counted per UTC day. Written only by the worker
 * (`apps/worker`); the API reads it for the owner dashboard.
 */
export const organizationViewDaily = pgTable(
  "organization_view_daily",
  {
    organizationHandle: text("organization_handle")
      .notNull()
      .references(() => organizations.handle, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    day: date("day", { mode: "string" }).notNull(),
    views: integer("views").notNull(),
    demoViews: integer("demo_views").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.organizationHandle, table.day] }),
    // The latest rolled-up day, asked for on every dashboard load.
    index("organization_view_daily_day_idx").on(table.day),
  ],
);

/** An organization as services pass it around: unset fields are absent. */
export interface IOrganization {
  id: string;
  handle: string;
  name: string;
  ownerEmail: string;
  tag?: OrganizationTag;
  domains: OrganizationDomain[];
  description?: string;
  teamSize?: number;
  location: {
    city?: string;
    state?: string;
    address?: string;
    mapIframe?: string;
  };
  website?: string;
  contactEmail?: string;
  contactPhone?: string;
  logo?: string;
  cover?: string;
  gallery: string[];
  socialLinks: IOrganizationSocialLinks;
  leadership: IOrganizationLeader[];
  sponsorship: { enabled: boolean };
  fundsRaised?: number;
  fundsGoal?: number;
  raisedViaPlatformPaise: number;
  followers: number;
  status: OrganizationStatus;
  verified: boolean;
  members: IOrganizationMember[];
  createdAt: Date;
  updatedAt: Date;
}
