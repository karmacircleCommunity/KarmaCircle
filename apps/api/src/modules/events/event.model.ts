import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { organizations } from "../organizations/organization.model";
import { users } from "../users/user.model";
import {
  EVENT_ACCESS_LEVELS,
  EVENT_TYPES,
  REGISTRATION_STATUSES,
  type EventAccess,
  type EventType,
  type RegistrationStatus,
} from "./event.constants";

/**
 * Where an event happens. `Hybrid` (PG-10) has both a venue and a live stream,
 * so it needs the in-person fields and the online ones.
 */
export const EVENT_MODES = ["Online", "Offline", "Hybrid"] as const;
export type EventMode = (typeof EVENT_MODES)[number];

/**
 * Where an event is in its life. A `draft` (PG-15) is saved but visible only
 * to its own organization; `published` is public; `cancelled` (PG-2) stays
 * public with a badge. Postponed events are still to do.
 */
export const EVENT_STATUSES = ["draft", "published", "cancelled"] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

/** One line of the run sheet on the event detail page — pre-formatted, not a
 *  timestamp: a schedule is written in the event's own timezone, and
 *  converting "9:00 pm" into a reader's own would be actively wrong for
 *  anyone reading from elsewhere (same rule the frontend's own
 *  `EventAgendaItem` type already documents). */
export interface IEventAgendaItem {
  time: string;
  title: string;
  detail?: string;
}

/** What an event costs to attend. Absent on the document means free, which
 *  is the case for almost every event on the circle — these are nonprofit
 *  drives, so a price is the exception worth spelling out rather than a
 *  field to fill with a zero. */
export interface IEventCost {
  amount: number;
  currency: string;
  note?: string;
}

/** The money an event is raising alongside the volunteering, if any. Same
 *  vocabulary as `Organization.fundsRaised`/`fundsGoal` — raised-of-goal, a
 *  currency, supporters — so one progress bar reads the same way
 *  everywhere in the app. */
export interface IEventFundraiser {
  purpose: string;
  goal: number;
  raised: number;
  currency: string;
  supporters: number;
}

/** A column list as SQL text, for a check constraint. */
const oneOf = (values: readonly string[]) =>
  sql.raw(values.map((value) => `'${value}'`).join(", "));

const moment = (name: string) => timestamp(name, { withTimezone: true });

const textList = (name: string) =>
  text(name)
    .array()
    .notNull()
    .default(sql`'{}'::text[]`);

const createdAt = () => moment("created_at").notNull().defaultNow();
const updatedAt = () =>
  moment("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

export const events = pgTable(
  "events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The public page address. Chosen once and never changed. */
    uid: text("uid").notNull().unique(),
    name: text("name").notNull(),
    /** Always there on a published or cancelled event; a draft may lack it. */
    description: text("description"),
    /** A snapshot of the host's username and name at creation. */
    hostUsername: text("host_username").notNull(),
    hostName: text("host_name").notNull(),
    /**
     * The organization that owns the event, set by the server from the signed-in
     * host, never by the client. Every event is an organization's drive.
     */
    organizerHandle: text("organizer_handle")
      .notNull()
      .references(() => organizations.handle, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    coverImage: text("cover_image"),
    mode: text("mode", { enum: EVENT_MODES }).notNull(),
    address: text("address"),
    city: text("city"),
    state: text("state"),
    country: text("country"),
    mapIframe: text("map_iframe"),
    platform: text("platform"),
    /**
     * The meeting link is private: only `event.presenter.ts` puts it in a
     * response, for the hosting organization and the people going.
     */
    platformLink: text("platform_link"),
    startTime: moment("start_time").notNull(),
    endTime: moment("end_time").notNull(),
    startDate: moment("start_date").notNull(),
    endDate: moment("end_date").notNull(),
    /**
     * A trust badge, not a real government API integration, with the same
     * treatment as an organization's `verified`: server or seed set only.
     * Letting the creator declare government backing would be trivial to fake.
     */
    isGovernmentSponsored: boolean("is_government_sponsored")
      .notNull()
      .default(false),
    /** Who can join (PG-4), set by the organizer. */
    access: text("access", { enum: EVENT_ACCESS_LEVELS })
      .notNull()
      .default("open"),
    /**
     * Whether a full event takes a waitlist (PG-14). When off, a full event
     * refuses the next person.
     */
    waitlistEnabled: boolean("waitlist_enabled").notNull().default(true),
    /**
     * The IANA timezone the event is held in, such as `Asia/Kolkata` (PG-11).
     * The start and end are real instants either way; this says which clock the
     * organizer meant, so every viewer sees the event's own time (and their own
     * beside it). Without it an event is shown in the viewer's own timezone.
     */
    timezone: text("timezone"),
    /** What kind of event this is (PG-9). Limited by the request schema. */
    eventType: text("event_type", { enum: EVENT_TYPES }),
    /** Free-text tags, lower-case, at most 8 (PG-9). */
    tags: textList("tags"),
    /**
     * Most people who can join. Absent means no limit (PG-5). A soft limit
     * (PG-14): invited people and the organizer's own approvals can go past it.
     */
    capacity: integer("capacity"),
    /**
     * How many registrations are `going`. Changed only inside a transaction
     * that holds this row's lock, so the last spot cannot be taken twice.
     * Pending, waitlisted and declined people are not counted.
     */
    registrationCount: integer("registration_count").notNull().default(0),
    status: text("status", { enum: EVENT_STATUSES })
      .notNull()
      .default("published"),
    /** Set when `status` becomes `cancelled`; never cleared (no reinstate). */
    cancelledAt: moment("cancelled_at"),
    /** Long-form description, one paragraph per entry. */
    about: textList("about"),
    /** The run sheet. Absent or empty: the page skips that section. */
    agenda: jsonb("agenda").$type<IEventAgendaItem[]>(),
    /** What an attendee should turn up with, or be ready for. */
    bringAlong: textList("bring_along"),
    /** In person: directions, alongside the address. */
    gettingThere: text("getting_there"),
    /** Online: how and when the join link reaches an attendee. */
    linkDelivery: text("link_delivery"),
    /** Online: anything they need working before they join. */
    joinRequirements: text("join_requirements"),
    cost: jsonb("cost").$type<IEventCost>(),
    fundraiser: jsonb("fundraiser").$type<IEventFundraiser>(),
    /** Languages the session is actually run in. */
    languages: textList("languages"),
    /** Set only where there is a real restriction. */
    minimumAge: integer("minimum_age"),
    contactEmail: text("contact_email"),
    isDemo: boolean("is_demo").notNull().default(false),
    /**
     * Moves on with every change to the status or an editable field, so a save
     * based on an older read is refused. Joining and leaving leave it alone on
     * purpose: people joining must never make the organizer's save fail.
     */
    version: integer("version").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    // The directory splits on `end_time` (an event stays upcoming until it
    // ends) and sorts by `start_time`; events that start together keep the order
    // they were created in, with `id` settling the rest. A host's own list
    // matches either host column. The public lists have their own copy of the
    // sort index with `end_time` in it, so they skip finished events without
    // reading their rows, and count their totals from the index on `end_time`.
    // Both leave drafts out, which also keeps queries that read drafts, or join
    // from registrations, off them. Numbers: docs/db-performance.md.
    index("events_start_time_idx").on(
      table.startTime,
      table.createdAt,
      table.id,
    ),
    index("events_listed_start_time_idx")
      .on(table.startTime, table.createdAt, table.id, table.endTime)
      .where(sql`${table.status} <> 'draft'`),
    index("events_end_time_idx")
      .on(table.endTime)
      .where(sql`${table.status} <> 'draft'`),
    index("events_host_username_idx").on(
      table.hostUsername,
      table.startTime.desc(),
      table.createdAt.desc(),
      table.id.desc(),
    ),
    index("events_organizer_handle_idx").on(
      table.organizerHandle,
      table.startTime.desc(),
      table.createdAt.desc(),
      table.id.desc(),
    ),
    check("events_mode_check", sql`${table.mode} in (${oneOf(EVENT_MODES)})`),
    check(
      "events_status_check",
      sql`${table.status} in (${oneOf(EVENT_STATUSES)})`,
    ),
    check(
      "events_access_check",
      sql`${table.access} in (${oneOf(EVENT_ACCESS_LEVELS)})`,
    ),
    check(
      "events_description_check",
      sql`${table.status} = 'draft' or ${table.description} is not null`,
    ),
    check("events_capacity_check", sql`${table.capacity} >= 1`),
    check(
      "events_registration_count_check",
      sql`${table.registrationCount} >= 0`,
    ),
  ],
);

export const eventRegistrations = pgTable(
  "event_registrations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventUid: text("event_uid")
      .notNull()
      .references(() => events.uid, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** A snapshot of the person's email and name when they registered. */
    attendeeEmail: text("attendee_email").notNull(),
    attendeeName: text("attendee_name").notNull(),
    status: text("status", { enum: REGISTRATION_STATUSES })
      .notNull()
      .default("going"),
    /** What the person wrote when asking to join an approval event (PG-4). */
    note: text("note"),
    /** When the organizer last approved or declined the person (PG-14). */
    decidedAt: moment("decided_at"),
    /** Set by the organizer when the attendee turns up (PG-6). */
    checkedInAt: moment("checked_in_at"),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    // One registration per person per event.
    unique("event_registrations_event_user_unique").on(
      table.eventUid,
      table.userId,
    ),
    index("event_registrations_user_id_idx").on(table.userId),
    index("event_registrations_event_status_idx").on(
      table.eventUid,
      table.status,
      table.createdAt,
      table.id,
    ),
    check(
      "event_registrations_status_check",
      sql`${table.status} in (${oneOf(REGISTRATION_STATUSES)})`,
    ),
  ],
);

/** An email the organizer invited to an event (PG-4). */
export const eventInvites = pgTable(
  "event_invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventUid: text("event_uid")
      .notNull()
      .references(() => events.uid, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    /** Lower-cased. The invited person must sign in with this exact email. */
    email: text("email").notNull(),
    /** Email of the organization account that sent the invite. */
    invitedBy: text("invited_by").notNull(),
    /** Set when the person registers through the invite. */
    usedAt: moment("used_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    unique("event_invites_event_email_unique").on(table.eventUid, table.email),
    // "Which events am I invited to": looked up by the invited email alone.
    index("event_invites_email_idx").on(table.email),
  ],
);

export interface IEvent {
  id: string;
  name: string;
  uid: string;
  /** Always there on a published or cancelled event; a draft may lack it. */
  description?: string;
  hostUsername: string;
  hostName: string;
  /** The organization that owns the event. */
  organizerHandle: string;
  coverImage?: string;
  mode: EventMode;
  address?: string;
  city?: string;
  state?: string;
  country?: string;
  mapIframe?: string;
  platform?: string;
  /** Private: see `event.presenter.ts`. */
  platformLink?: string;
  startTime: Date;
  endTime: Date;
  startDate: Date;
  endDate: Date;
  isGovernmentSponsored: boolean;
  access: EventAccess;
  waitlistEnabled: boolean;
  /**
   * The IANA timezone the event is held in, such as `Asia/Kolkata` (PG-11).
   * The start and end are real instants either way; this says which clock the
   * organizer meant, so every viewer sees the event's own time (and their own
   * beside it). Without it an event is
   * shown in the viewer's own timezone.
   */
  timezone?: string;
  /** What kind of event this is (PG-9). */
  eventType?: EventType;
  /** Free-text tags, lower-case, at most 8 (PG-9). */
  tags: string[];
  /**
   * Most people who can join. Absent means no limit (PG-5). A soft limit
   * (PG-14): invited people and the organizer's own approvals can go past it.
   */
  capacity?: number;
  /** How many registrations are `going`. */
  registrationCount: number;
  /** `cancelled` events stay visible with a badge and refuse new joins. */
  status: EventStatus;
  /** Set when `status` becomes `cancelled`; never cleared (no reinstate yet). */
  cancelledAt?: Date;
  /** Long-form description, one paragraph per entry, for the detail page's
   *  "About this event" section. */
  about: string[];
  /** The timeline/run sheet. Absent or empty — the detail page simply skips
   *  that section, per this codebase's "nothing invented" rule. */
  agenda?: IEventAgendaItem[];
  /** What an attendee should turn up with, or be ready for. */
  bringAlong: string[];
  /** Offline events — directions, alongside the existing `address`/`city`. */
  gettingThere?: string;
  /** Online events — how/when the join link reaches an attendee. */
  linkDelivery?: string;
  /** Online events — anything they need working before they join. */
  joinRequirements?: string;
  cost?: IEventCost;
  fundraiser?: IEventFundraiser;
  /** Languages the session is actually run in. */
  languages: string[];
  /** Set only where there is a real restriction. */
  minimumAge?: number;
  contactEmail?: string;
  isDemo: boolean;
  /** See the column of the same name. */
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface IEventRegistration {
  id: string;
  eventUid: string;
  userId: string;
  attendeeEmail: string;
  attendeeName: string;
  status: RegistrationStatus;
  note?: string;
  decidedAt?: Date;
  checkedInAt?: Date;
  isDemo: boolean;
  createdAt: Date;
  updatedAt: Date;
}
