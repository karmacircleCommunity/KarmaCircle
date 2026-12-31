import {
  SQL,
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  notExists,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import { DbExecutor, db } from "../../config/database";
import { STATUS_CODE, STATUS_MESSAGE } from "../../constants/http-status";
import { withoutNulls } from "../../db/rows";
import { containsPattern } from "../../db/search";
import { DAILY_LIMITS, spendDailyBudget } from "../../middleware/budget";
import { AppError } from "../../middleware/error-handler";
import {
  findByOwnerEmail,
  findOrCreateForOwner,
} from "../organizations/organization.service";
import { findByEmail } from "../users/user.service";
import type { IUser } from "../users/user.model";
import {
  CreateEventInput,
  UpdateEventInput,
  assertEventRules,
} from "./event.validation";
import {
  IEvent,
  IEventRegistration,
  eventInvites,
  eventRegistrations,
  events,
} from "./event.model";
import { transactionWithEmails } from "./event.notifications";
import {
  EVENT_INVITES_PER_EVENT_MAX,
  type EventAccess,
  type EventType,
  type RegistrationStatus,
} from "./event.constants";

type EventRow = typeof events.$inferSelect;
type EventValues = Partial<typeof events.$inferInsert>;
type RegistrationRow = typeof eventRegistrations.$inferSelect;

const toEvent = (row: EventRow): IEvent => withoutNulls(row);

const toRegistration = (row: RegistrationRow): IEventRegistration =>
  withoutNulls(row);

async function findEvent(
  where: SQL | undefined,
  executor: DbExecutor = db,
): Promise<IEvent | null> {
  const [row] = await executor.select().from(events).where(where).limit(1);
  return row ? toEvent(row) : null;
}

/**
 * Reads an event and holds its row until the transaction ends. Everything that
 * counts or changes who is going does this first, so two such changes to one
 * event happen one after the other.
 */
async function lockEvent(
  tx: DbExecutor,
  where: SQL | undefined,
): Promise<IEvent | null> {
  const [row] = await tx
    .select()
    .from(events)
    .where(where)
    .limit(1)
    .for("update");
  return row ? toEvent(row) : null;
}

const publicEvent = (uid: string) =>
  and(eq(events.uid, uid), ne(events.status, "draft"));

export async function findByUid(uid: string) {
  return findEvent(eq(events.uid, uid));
}

/**
 * The event for a public action (join, leave, registration check). A draft
 * (PG-15) does not exist to anyone but its organization, so it answers as not
 * found here rather than admitting it is there.
 */
export async function findPublicByUid(uid: string) {
  return findEvent(publicEvent(uid));
}

/**
 * The handle of the organization this account runs. `null` for a personal
 * account, and for an organization account that has no record yet, neither of
 * which hosts anything.
 */
export async function findHostHandle(user: IUser): Promise<string | null> {
  if (user.userType !== "organization") return null;
  const organization = await findByOwnerEmail(user.email);
  return organization?.handle ?? null;
}

/** Whether `email` is the organization that hosts `event`. Never throws. */
async function isHostOf(email: string, event: IEvent) {
  const user = await findByEmail(email);
  if (!user) return false;
  return (await findHostHandle(user)) === event.organizerHandle;
}

/**
 * The event as `viewerEmail` may see it (PG-15): a published or cancelled event
 * to anyone, a draft only to the organization that hosts it. `null` when the
 * event does not exist or is a draft the viewer does not own.
 */
export async function findViewableByUid(uid: string, viewerEmail?: string) {
  const event = await findByUid(uid);
  if (!event) return null;
  if (event.status !== "draft") return event;
  return viewerEmail && (await isHostOf(viewerEmail, event)) ? event : null;
}

/**
 * Whether `viewerEmail` is the organization `handle`. Lets the host list
 * include its own drafts while the same URL stays public for everyone else.
 */
export async function viewerOwnsHandle(
  viewerEmail: string | undefined,
  handle: string | undefined,
) {
  if (!viewerEmail || !handle) return false;
  const organization = await findByOwnerEmail(viewerEmail);
  return organization !== null && organization.handle === handle;
}

export interface EventListFilters {
  host?: string;
  search?: string;
  period?: "upcoming" | "past";
  mode?: "Online" | "Offline" | "Hybrid";
  access?: EventAccess;
  type?: EventType;
}

/**
 * An event is upcoming until it ends, so one that is running now is still
 * upcoming; it is past once its `endTime` has gone by. Joining, leaving and
 * invitations are different questions: they close when the event starts.
 */
function periodCondition(period: "upcoming" | "past") {
  const now = new Date();
  return period === "upcoming"
    ? gte(events.endTime, now)
    : lt(events.endTime, now);
}

/** One page of events matching `where`, and how many match in all. */
async function findEventPage(
  where: SQL | undefined,
  orderBy: SQL[],
  pagination: { skip: number; limit: number },
) {
  const [rows, total] = await Promise.all([
    db
      .select()
      .from(events)
      .where(where)
      .orderBy(...orderBy)
      .offset(pagination.skip)
      .limit(pagination.limit),
    db.$count(events, where),
  ]);
  return { data: rows.map(toEvent), total };
}

export async function findAll(
  filters: EventListFilters,
  pagination: { skip: number; limit: number },
  options: { includeDrafts?: boolean } = {},
) {
  const conditions: Array<SQL | undefined> = [];

  // Drafts (PG-15) are listed only for the organization that owns them.
  if (!options.includeDrafts) conditions.push(ne(events.status, "draft"));

  if (filters.host) {
    conditions.push(
      or(
        eq(events.hostUsername, filters.host),
        eq(events.organizerHandle, filters.host),
      ),
    );
  }

  if (filters.search) {
    const term = containsPattern(filters.search);
    conditions.push(
      or(
        ilike(events.name, term),
        ilike(events.city, term),
        ilike(events.hostName, term),
        sql`exists (select 1 from unnest(${events.tags}) as tag where tag ilike ${term})`,
      ),
    );
  }

  if (filters.period) conditions.push(periodCondition(filters.period));

  if (filters.mode) conditions.push(eq(events.mode, filters.mode));
  if (filters.type) conditions.push(eq(events.eventType, filters.type));
  if (filters.access) conditions.push(eq(events.access, filters.access));

  // Newest first for `past`, and for one host's whole list (`host` with no
  // `period`): a host with more events than fit in a page must keep its
  // newest and upcoming ones, and lose its oldest. Every other list is
  // soonest first. Events that start at the same moment follow the order they
  // were created in, with `id` last, so a page boundary can never repeat or skip
  // one.
  const newestFirst =
    filters.period === "past" ||
    (filters.period === undefined && !!filters.host);
  const direction = newestFirst ? desc : asc;

  return findEventPage(
    and(...conditions),
    [
      direction(events.startTime),
      direction(events.createdAt),
      direction(events.id),
    ],
    pagination,
  );
}

async function requireAccount(email: string): Promise<IUser> {
  const user = await findByEmail(email);
  if (!user) {
    throw new AppError(STATUS_CODE.UNAUTHORIZED, STATUS_MESSAGE.UNAUTHORIZED);
  }
  return user;
}

export async function findForAttendee(
  email: string,
  pagination: {
    skip: number;
    limit: number;
    period: "upcoming" | "past";
  },
) {
  const attendee = await requireAccount(email);

  const where = and(
    eq(eventRegistrations.userId, attendee.id),
    periodCondition(pagination.period),
  );
  const registered = eq(eventRegistrations.eventUid, events.uid);
  const direction = pagination.period === "upcoming" ? asc : desc;

  const [rows, [{ total }]] = await Promise.all([
    db
      .select({ event: events, status: eventRegistrations.status })
      .from(eventRegistrations)
      .innerJoin(events, registered)
      .where(where)
      .orderBy(direction(events.startTime), direction(events.uid))
      .offset(pagination.skip)
      .limit(pagination.limit),
    db
      .select({ total: count() })
      .from(eventRegistrations)
      .innerJoin(events, registered)
      .where(where),
  ]);

  // Each event carries the person's own standing (PG-14): going, asked to
  // join, on the waitlist, or not approved.
  return {
    events: rows.map((row) => toEvent(row.event)),
    statusByUid: new Map(rows.map((row) => [row.event.uid, row.status])),
    total,
  };
}

/**
 * The upcoming events the attendee has been invited to by email (PG-4) and has
 * not joined yet: what the "Invited" tab of My Events lists. A draft or
 * cancelled event, one that has started, and one the person already holds a
 * registration for are left out.
 */
export async function findInvitedFor(
  email: string,
  pagination: { skip: number; limit: number },
) {
  const attendee = await requireAccount(email);

  const where = and(
    inArray(
      events.uid,
      db
        .select({ uid: eventInvites.eventUid })
        .from(eventInvites)
        .where(
          and(
            eq(eventInvites.email, attendee.email.toLowerCase()),
            isNull(eventInvites.usedAt),
          ),
        ),
    ),
    notExists(
      db
        .select({ id: eventRegistrations.id })
        .from(eventRegistrations)
        .where(
          and(
            eq(eventRegistrations.userId, attendee.id),
            eq(eventRegistrations.eventUid, events.uid),
          ),
        ),
    ),
    notInArray(events.status, ["draft", "cancelled"]),
    gte(events.startTime, new Date()),
  );

  return findEventPage(
    where,
    [asc(events.startTime), asc(events.uid)],
    pagination,
  );
}

/**
 * Adds `requestCount` (people waiting on the organizer: pending requests and
 * the waitlist) to each event, for the host's own list (PG-14). One grouped
 * query for the whole page, never per event.
 */
export async function withRequestCounts<T extends { uid: string }>(list: T[]) {
  if (list.length === 0) return [];
  const counts = await db
    .select({ uid: eventRegistrations.eventUid, total: count() })
    .from(eventRegistrations)
    .where(
      and(
        inArray(
          eventRegistrations.eventUid,
          list.map((event) => event.uid),
        ),
        inArray(eventRegistrations.status, ["pending", "waitlisted"]),
      ),
    )
    .groupBy(eventRegistrations.eventUid);
  const byUid = new Map(counts.map((row) => [row.uid, row.total]));
  return list.map((event) => ({
    ...event,
    requestCount: byUid.get(event.uid) ?? 0,
  }));
}

/** What the owner dashboard shows about an organization's published events. */
export async function findHostedSummary(handle: string, listSize: number) {
  // Drafts (PG-15) are not counted or listed: they are managed on Your events.
  const hosted = and(
    eq(events.organizerHandle, handle),
    ne(events.status, "draft"),
  );

  const [rows, total, demoTotal, registrations] = await Promise.all([
    db
      .select()
      .from(events)
      .where(hosted)
      .orderBy(desc(events.startTime), desc(events.createdAt), desc(events.id))
      .limit(listSize),
    db.$count(events, hosted),
    db.$count(events, and(hosted, eq(events.isDemo, true))),
    db
      .select({ uid: eventRegistrations.eventUid, total: count() })
      .from(eventRegistrations)
      .innerJoin(events, eq(eventRegistrations.eventUid, events.uid))
      .where(and(hosted, eq(eventRegistrations.status, "going")))
      .groupBy(eventRegistrations.eventUid),
  ]);
  const byUid = new Map(registrations.map((row) => [row.uid, row.total]));

  return {
    total,
    demoTotal,
    registrationTotal: registrations.reduce((sum, row) => sum + row.total, 0),
    events: rows.map((row) => ({
      ...toEvent(row),
      registrations: byUid.get(row.uid) ?? 0,
    })),
  };
}

/** Someone else changed or removed the event between our read and our write. */
const eventChanged = () =>
  new AppError(STATUS_CODE.CONFLICT, STATUS_MESSAGE.EVENT_CHANGED);

/** The event as it was read: matches only while nobody has changed it since. */
const unchanged = (event: IEvent) =>
  and(eq(events.id, event.id), eq(events.version, event.version));

const nextVersion = sql`${events.version} + 1`;

/**
 * Saves a change to a loaded event. Refused with `409` when the event was
 * changed or deleted since it was read, so the rules the change was judged by
 * still hold when it lands (a draft cannot be emptied while it is published).
 */
async function saveEvent(
  event: IEvent,
  values: EventValues,
  executor: DbExecutor = db,
): Promise<IEvent> {
  const [row] = await executor
    .update(events)
    .set({ ...values, version: nextVersion })
    .where(unchanged(event))
    .returning();
  if (!row) throw eventChanged();
  return toEvent(row);
}

export async function createEvent(
  email: string,
  data: CreateEventInput,
): Promise<IEvent> {
  const addressTaken = () =>
    new AppError(STATUS_CODE.CONFLICT, STATUS_MESSAGE.EVENT_UID_ALREADY_EXISTS);

  // Friendly early answer. This is not race-safe on its own: the unique
  // constraint on `uid` is the real guard, handled at the insert below.
  if (await findByUid(data.uid)) {
    throw addressTaken();
  }

  const host = await requireAccount(email);

  // Every event on the circle is an NGO-run drive, not something a plain
  // individual account hosts (September 2026; see events.md).
  if (host.userType !== "organization") {
    throw new AppError(
      STATUS_CODE.FORBIDDEN,
      STATUS_MESSAGE.NOT_AN_ORGANIZATION,
    );
  }

  const hostName = host.name?.trim();
  if (!hostName) {
    throw new AppError(
      STATUS_CODE.BAD_REQUEST,
      "Add a name to your account before creating an event.",
    );
  }

  // `findOrCreateForOwner`, not `findByOwnerEmail`: it creates the record for
  // an organization account that has none, the same guarantee
  // `organization.controller.ts#getMine`/`updateMine` rely on, so this never
  // resolves to nothing for a real organization host.
  const organization = await findOrCreateForOwner({
    email,
    userName: host.userName,
    name: host.name,
  });

  // `capacity: null` only means "remove the limit" when editing; on create it
  // just means no limit, so it is dropped rather than stored.
  const { capacity, mapIframe, ...fields } = data;
  const values: typeof events.$inferInsert = {
    ...withoutEmpty(fields),
    ...(mapIframe !== undefined && { mapIframe: mapIframe.trim() }),
    ...(capacity ? { capacity } : {}),
    hostName,
    hostUsername: host.userName,
    organizerHandle: organization.handle,
  };
  // Only the chosen mode's fields are kept, as on edit.
  for (const field of staleFieldsFor(data.mode)) delete values[field];

  // Two organizers submitting the same address at once can both pass the check
  // above; the unique constraint lets only one of them insert.
  const [row] = await db
    .insert(events)
    .values(values)
    .onConflictDoNothing({ target: events.uid })
    .returning();
  if (!row) throw addressTaken();
  return toEvent(row);
}

/**
 * Loads an event for an organizer action (edit or cancel) and checks that the
 * caller owns it. `404` unknown event, `401` the token's
 * account is gone, `403 NOT_AN_ORGANIZATION` for a personal account, `403` for
 * another organization's event.
 */
async function findManagedEvent(email: string, uid: string) {
  const event = await findByUid(uid);
  if (!event) {
    throw new AppError(STATUS_CODE.NOT_FOUND, STATUS_MESSAGE.EVENT_NOT_FOUND);
  }

  const user = await requireAccount(email);
  if (user.userType !== "organization") {
    throw new AppError(
      STATUS_CODE.FORBIDDEN,
      STATUS_MESSAGE.NOT_AN_ORGANIZATION,
    );
  }

  if ((await findHostHandle(user)) !== event.organizerHandle) {
    throw new AppError(STATUS_CODE.FORBIDDEN, STATUS_MESSAGE.FORBIDDEN);
  }

  return event;
}

/** What an organizer can only do while an event is neither over nor cancelled. */
type OpenEventAction = "edit" | "cancel" | "unpublish" | "decide";

/** How each action is refused for a cancelled event, and for an ended one. */
const CLOSED_EVENT_MESSAGES: Record<
  OpenEventAction,
  { cancelled: string; ended: string }
> = {
  edit: {
    cancelled: "A cancelled event cannot be edited.",
    ended: "An event that has already ended cannot be edited.",
  },
  cancel: {
    cancelled: "This event is already cancelled.",
    ended: "An event that has already ended cannot be cancelled.",
  },
  unpublish: {
    cancelled: "This event is already cancelled.",
    ended: "An event that has already ended cannot go back to a draft.",
  },
  decide: {
    cancelled: "This event was cancelled.",
    ended:
      "This event has already ended, so who is going can no longer change.",
  },
};

function assertEventStillOpen(event: IEvent, action: OpenEventAction) {
  if (event.status === "cancelled") {
    throw new AppError(
      STATUS_CODE.CONFLICT,
      CLOSED_EVENT_MESSAGES[action].cancelled,
    );
  }
  if (event.endTime.getTime() < Date.now()) {
    throw new AppError(
      STATUS_CODE.CONFLICT,
      CLOSED_EVENT_MESSAGES[action].ended,
    );
  }
}

const OFFLINE_ONLY_FIELDS = [
  "address",
  "city",
  "state",
  "country",
  "mapIframe",
  "gettingThere",
] as const;
const ONLINE_ONLY_FIELDS = [
  "platform",
  "platformLink",
  "linkDelivery",
  "joinRequirements",
] as const;

/**
 * The fields that do not belong to a mode and are therefore dropped: an Online
 * event has no venue, an Offline one no join link, and a Hybrid one (PG-10)
 * keeps both.
 */
function staleFieldsFor(
  mode: IEvent["mode"],
): ReadonlyArray<
  (typeof OFFLINE_ONLY_FIELDS)[number] | (typeof ONLINE_ONLY_FIELDS)[number]
> {
  if (mode === "Online") return OFFLINE_ONLY_FIELDS;
  if (mode === "Offline") return ONLINE_ONLY_FIELDS;
  return [];
}

/**
 * A create body with its empty values dropped: `null` is only meaningful when
 * editing, and `undefined` is what a blank draft field parses to.
 */
function withoutEmpty<T extends Record<string, unknown>>(fields: T) {
  return Object.fromEntries(
    Object.entries(fields).filter(
      ([, value]) => value !== null && value !== undefined,
    ),
  ) as { [K in keyof T]: Exclude<T[K], null> };
}

/** How many registrations hold a spot. */
function countGoing(uid: string, executor: DbExecutor) {
  return executor.$count(
    eventRegistrations,
    and(
      eq(eventRegistrations.eventUid, uid),
      eq(eventRegistrations.status, "going"),
    ),
  );
}

/**
 * The columns that set or remove an event's capacity (PG-5). Setting one
 * recounts `registrationCount` from the registrations that are going, and
 * refuses a limit below the number of people going. People pending or on the
 * waitlist do not count. Call it while holding the event's lock.
 */
async function capacityValues(
  tx: DbExecutor,
  uid: string,
  capacity: number | null,
): Promise<EventValues> {
  if (capacity === null) return { capacity: null };

  const registered = await countGoing(uid, tx);
  if (capacity < registered) {
    throw new AppError(
      STATUS_CODE.CONFLICT,
      `Capacity cannot be lower than the ${registered} ${registered === 1 ? "person" : "people"} already going.`,
    );
  }
  return { capacity, registrationCount: registered };
}

/** What an edit changed that the people going need to hear about. */
export interface EventChanges {
  time: boolean;
  mode: boolean;
  /** The event has a venue and it is not the one it had. */
  venue: boolean;
  /** The event has a meeting link and it is not the one it had. */
  meetingLink: boolean;
}

/**
 * The parts of an event an attendee plans around. Times are compared to the
 * minute, which is all anyone is shown, and only the fields the mode uses count,
 * so clearing a leftover field the mode ignores is not a change.
 */
function planningDetails(event: IEvent) {
  const toMinute = (date: Date) => Math.floor(date.getTime() / 60_000);
  return {
    time: `${toMinute(event.startTime)}-${toMinute(event.endTime)}`,
    mode: event.mode,
    venue:
      event.mode === "Online"
        ? ""
        : JSON.stringify(
            [event.address, event.city, event.state, event.country].map(
              (part) => part ?? "",
            ),
          ),
    meetingLink: event.mode === "Offline" ? "" : (event.platformLink ?? ""),
  };
}

/** `null` when nothing an attendee plans around is different. */
function diffPlanningDetails(
  before: ReturnType<typeof planningDetails>,
  after: ReturnType<typeof planningDetails>,
): EventChanges | null {
  const changes: EventChanges = {
    time: before.time !== after.time,
    mode: before.mode !== after.mode,
    // Losing the venue or the link only happens with a change of mode, which
    // says so itself.
    venue: after.venue !== "" && before.venue !== after.venue,
    meetingLink:
      after.meetingLink !== "" && before.meetingLink !== after.meetingLink,
  };
  return Object.values(changes).some(Boolean) ? changes : null;
}

/**
 * Edits an event. The page address (`uid`) never changes. The merged event
 * must still satisfy the rules for its status (a draft may stay incomplete, a
 * published event may not become so), except that a start time left alone may
 * already be in the past (an event in progress can still fix a typo), and only
 * the fields of the chosen mode are kept, so switching an event from Offline
 * to Online drops its address instead of leaving it stored but hidden.
 * The people going are emailed what moved; nothing is sent for a draft, or for
 * an edit that moved nothing they plan around.
 */
export async function updateEvent(
  email: string,
  uid: string,
  data: UpdateEventInput,
): Promise<IEvent> {
  const event = await findManagedEvent(email, uid);
  assertEventStillOpen(event, "edit");
  const isDraft = event.status === "draft";

  const startChanged =
    data.startTime !== undefined &&
    data.startTime.getTime() !== event.startTime.getTime();
  const merged = {
    mode: data.mode ?? event.mode,
    startTime: data.startTime ?? event.startTime,
    endTime: data.endTime ?? event.endTime,
    description: "description" in data ? data.description : event.description,
    coverImage: "coverImage" in data ? data.coverImage : event.coverImage,
    city: "city" in data ? data.city : event.city,
    state: "state" in data ? data.state : event.state,
    country: "country" in data ? data.country : event.country,
    address: "address" in data ? data.address : event.address,
    platform: "platform" in data ? data.platform : event.platform,
    platformLink:
      "platformLink" in data ? data.platformLink : event.platformLink,
  };
  assertEventRules(
    merged,
    isDraft
      ? { requireFutureStart: startChanged, stage: "draft" }
      : {
          requireFutureStart: startChanged,
          stage: "published-edit",
          edited: new Set(Object.keys(data)),
        },
  );

  const before = planningDetails(event);
  const { capacity, ...fields } = data;
  // `null` (or a blank text) removes an optional field; anything else replaces
  // it.
  const values: Record<string, unknown> = Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [key, value ?? null]),
  );
  if (typeof values.mapIframe === "string") {
    values.mapIframe = values.mapIframe.trim();
  }
  for (const field of staleFieldsFor(merged.mode)) values[field] = null;

  return transactionWithEmails(async (tx, queueEmail) => {
    if (!(await lockEvent(tx, unchanged(event)))) throw eventChanged();
    const saved = await saveEvent(
      event,
      {
        ...(values as EventValues),
        ...(capacity !== undefined &&
          (await capacityValues(tx, uid, capacity))),
      },
      tx,
    );

    // The people going hear about a change to what they plan around.
    const changes = isDraft
      ? null
      : diffPlanningDetails(before, planningDetails(saved));
    if (changes) {
      await queueEmail({ kind: "changed", event: saved, changes });
    }
    return saved;
  });
}

/**
 * Cancels an event: the status flips to `cancelled`, the event stays public
 * with a badge, and new joins are refused. Existing registrations are kept. The
 * flip happens in one conditional update, so of two taps only one succeeds and
 * the attendees are told once. It also moves the version on, so an edit or
 * unpublish that read the event before this cannot save over the cancellation.
 */
export async function cancelEvent(email: string, uid: string): Promise<IEvent> {
  const event = await findManagedEvent(email, uid);
  if (event.status === "draft") {
    throw new AppError(
      STATUS_CODE.CONFLICT,
      "A draft has not been published, so there is nothing to cancel. Delete it instead.",
    );
  }
  assertEventStillOpen(event, "cancel");

  return transactionWithEmails(async (tx, queueEmail) => {
    const [row] = await tx
      .update(events)
      .set({
        status: "cancelled",
        cancelledAt: new Date(),
        version: nextVersion,
      })
      .where(
        and(
          eq(events.id, event.id),
          notInArray(events.status, ["cancelled", "draft"]),
        ),
      )
      .returning();
    if (!row) throw eventChanged();
    const cancelled = toEvent(row);
    await queueEmail({ kind: "cancelled", event: cancelled });
    return cancelled;
  });
}

/**
 * Makes a draft public (PG-15). The event has to be as complete as one published
 * straight away: description, cover image and the mode's fields present, and the
 * start still in the future. `409` for an event that is not a draft.
 */
export async function publishEvent(
  email: string,
  uid: string,
): Promise<IEvent> {
  const event = await findManagedEvent(email, uid);
  if (event.status === "published") {
    throw new AppError(
      STATUS_CODE.CONFLICT,
      "This event is already published.",
    );
  }
  if (event.status === "cancelled") {
    throw new AppError(
      STATUS_CODE.CONFLICT,
      "A cancelled event cannot be published.",
    );
  }

  assertEventRules(
    {
      mode: event.mode,
      startTime: event.startTime,
      endTime: event.endTime,
      description: event.description,
      coverImage: event.coverImage,
      city: event.city,
      state: event.state,
      country: event.country,
      address: event.address,
      platform: event.platform,
      platformLink: event.platformLink,
    },
    { requireFutureStart: true, stage: "publish" },
  );

  return saveEvent(event, { status: "published" });
}

/**
 * Takes a published event back to a draft, hidden from everyone but its
 * organization (PG-15). Refused with `409` once anyone has registered (the
 * event is cancelled instead, which keeps them informed of what happened), for
 * a cancelled or ended event, and for one that is already a draft.
 */
export async function unpublishEvent(
  email: string,
  uid: string,
): Promise<IEvent> {
  const event = await findManagedEvent(email, uid);
  if (event.status === "draft") {
    throw new AppError(STATUS_CODE.CONFLICT, "This event is already a draft.");
  }
  assertEventStillOpen(event, "unpublish");

  return db.transaction(async (tx) => {
    if (!(await lockEvent(tx, unchanged(event)))) throw eventChanged();

    const registered = await tx.$count(
      eventRegistrations,
      eq(eventRegistrations.eventUid, uid),
    );
    if (registered > 0) {
      throw new AppError(
        STATUS_CODE.CONFLICT,
        `${registered} ${registered === 1 ? "person has" : "people have"} already registered, so this event cannot go back to a draft. Cancel it instead.`,
      );
    }

    return saveEvent(event, { status: "draft" }, tx);
  });
}

/**
 * Deletes a draft for good (PG-15). Only a draft can go: it was never public
 * and has no registrations, so nothing depends on it. A published or cancelled
 * event answers `409` (cancel instead; published events are never deleted).
 */
export async function deleteDraft(email: string, uid: string): Promise<void> {
  const event = await findManagedEvent(email, uid);
  if (event.status !== "draft") {
    throw new AppError(
      STATUS_CODE.CONFLICT,
      "Only a draft can be deleted. Cancel a published event instead.",
    );
  }
  // Still a draft at the moment of deleting: one published meanwhile stays.
  const deleted = await db
    .delete(events)
    .where(and(eq(events.id, event.id), eq(events.status, "draft")))
    .returning({ id: events.id });
  if (deleted.length === 0) throw eventChanged();
}

/** Whether a limited event has no room left for someone else to go. */
const isFull = (event: IEvent) =>
  event.capacity !== undefined && event.registrationCount >= event.capacity;

/** Counts one more person going. Call it while holding the event's lock. */
async function takeSpot(tx: DbExecutor, uid: string): Promise<IEvent> {
  const [row] = await tx
    .update(events)
    .set({ registrationCount: sql`${events.registrationCount} + 1` })
    .where(eq(events.uid, uid))
    .returning();
  return toEvent(row);
}

/** Gives one spot back. Never drops the counter below zero. */
async function releaseSpot(tx: DbExecutor, uid: string) {
  await tx
    .update(events)
    .set({
      registrationCount: sql`greatest(${events.registrationCount} - 1, 0)`,
    })
    .where(eq(events.uid, uid));
}

const registrationOf = (uid: string, userId: string) =>
  and(
    eq(eventRegistrations.eventUid, uid),
    eq(eventRegistrations.userId, userId),
  );

const registrationById = (uid: string, id: string) =>
  and(eq(eventRegistrations.eventUid, uid), eq(eventRegistrations.id, id));

async function findRegistration(
  where: SQL | undefined,
  executor: DbExecutor = db,
): Promise<IEventRegistration | null> {
  const [row] = await executor
    .select()
    .from(eventRegistrations)
    .where(where)
    .limit(1);
  return row ? toRegistration(row) : null;
}

/**
 * Moves a registration that is not going to going (PG-4, PG-14) and takes a
 * spot for it, past the capacity if need be. `null` when the registration does
 * not exist or is already going. Call it while holding the event's lock.
 */
async function moveToGoing(tx: DbExecutor, uid: string, id: string) {
  const [moved] = await tx
    .update(eventRegistrations)
    .set({ status: "going", decidedAt: new Date() })
    .where(
      and(registrationById(uid, id), ne(eventRegistrations.status, "going")),
    )
    .returning();
  if (!moved) return null;
  await takeSpot(tx, uid);
  return toRegistration(moved);
}

const markInviteUsed = (tx: DbExecutor, inviteId: string) =>
  tx
    .update(eventInvites)
    .set({ usedAt: new Date() })
    .where(and(eq(eventInvites.id, inviteId), isNull(eventInvites.usedAt)));

async function findInvite(
  tx: DbExecutor,
  uid: string,
  email: string,
): Promise<{ id: string } | undefined> {
  const [invite] = await tx
    .select({ id: eventInvites.id })
    .from(eventInvites)
    .where(
      and(
        eq(eventInvites.eventUid, uid),
        eq(eventInvites.email, email.toLowerCase()),
      ),
    )
    .limit(1);
  return invite;
}

/**
 * Registers the authenticated person for an event, or asks for them (PG-4,
 * PG-14). What happens depends on who is joining and the event's access level:
 *
 * - an invited email goes straight in on any level, past the capacity (and
 *   turns a pending, waitlisted or declined request into going);
 * - `invite` events refuse everyone else with `403`;
 * - `open` events take the person (going), or waitlist them when the event is
 *   full and the waitlist is on, or answer `409` when it is full and it is off;
 * - `approval` events make the person `pending` for the organizer (or
 *   `waitlisted` when the event is already full and the waitlist is on).
 *
 * A person the organizer declined gets `403` and cannot ask again. Asking
 * twice is harmless and returns the existing standing. All of it happens while
 * holding the event's lock, so the event cannot be cancelled, filled or taken
 * offline halfway through.
 */
export async function joinEvent(email: string, uid: string, note?: string) {
  const attendee = await findByEmail(email);
  // Read before the transaction, so it never waits on a second connection.
  const attendeeHandle = attendee ? await findHostHandle(attendee) : null;

  return transactionWithEmails(async (tx, queueEmail) => {
    const event = await lockEvent(tx, publicEvent(uid));

    if (!event) {
      throw new AppError(STATUS_CODE.NOT_FOUND, STATUS_MESSAGE.EVENT_NOT_FOUND);
    }
    if (!attendee) {
      throw new AppError(STATUS_CODE.UNAUTHORIZED, STATUS_MESSAGE.UNAUTHORIZED);
    }
    if (event.status === "cancelled") {
      throw new AppError(STATUS_CODE.CONFLICT, "This event was cancelled.");
    }
    if (attendeeHandle && attendeeHandle === event.organizerHandle) {
      throw new AppError(STATUS_CODE.CONFLICT, "You are hosting this event.");
    }
    if (event.startTime.getTime() < Date.now()) {
      throw new AppError(
        STATUS_CODE.CONFLICT,
        "This event has already started.",
      );
    }

    const invite = await findInvite(tx, uid, attendee.email);
    const existing = await findRegistration(
      registrationOf(uid, attendee.id),
      tx,
    );
    const attendeeName = attendee.name || "";
    const standing = (status: RegistrationStatus, alreadyJoined: boolean) => ({
      status,
      alreadyJoined,
      /** Whether a confirmation email was queued for the person. */
      confirmationQueued: false,
    });
    // Only a person who is going gets the confirmation and counts toward the
    // organizer's joined notice.
    const confirm = async (current: IEvent) => {
      await queueEmail({
        kind: "join-confirmation",
        event: current,
        attendee: { email: attendee.email, name: attendeeName },
      });
      await queueEmail({
        kind: "organizer-joined",
        event: current,
        attendeeName,
      });
      return { ...standing("going", false), confirmationQueued: true };
    };

    if (existing) {
      if (existing.status !== "going" && invite) {
        // An invitation settles it: the organizer picked this person.
        await moveToGoing(tx, uid, existing.id);
        await markInviteUsed(tx, invite.id);
        const fresh = await findEvent(eq(events.uid, uid), tx);
        return confirm(fresh ?? event);
      }
      if (existing.status === "declined") {
        throw new AppError(
          STATUS_CODE.FORBIDDEN,
          "The organizer did not approve your request to join this event.",
        );
      }
      return standing(existing.status, true);
    }

    if (event.access === "invite" && !invite) {
      throw new AppError(
        STATUS_CODE.FORBIDDEN,
        "This event is invite-only. Only people the organizer invited can join.",
      );
    }

    let status: RegistrationStatus;
    if (invite) {
      status = "going";
    } else if (isFull(event)) {
      if (!event.waitlistEnabled) {
        throw new AppError(STATUS_CODE.CONFLICT, "This event is full.");
      }
      status = "waitlisted";
    } else {
      status = event.access === "open" ? "going" : "pending";
    }

    await tx.insert(eventRegistrations).values({
      eventUid: uid,
      userId: attendee.id,
      attendeeEmail: attendee.email,
      attendeeName,
      status,
      ...(status !== "going" && note ? { note } : {}),
    });
    if (invite) await markInviteUsed(tx, invite.id);

    if (status === "pending" || status === "waitlisted") {
      // A new request or waitlist spot waits on the organizer, so tell them.
      await queueEmail({
        kind: "organizer-request",
        event,
        attendeeName,
        status,
      });
      return standing(status, false);
    }
    return confirm(await takeSpot(tx, uid));
  });
}

/**
 * A person gives up their place or their request (PG-3). Works for going,
 * pending and waitlisted registrations alike. `404` for an unknown event,
 * `409` once the event has started (a registration from then on is a record of
 * who was there), `404` if they had none, and `409` for a person the organizer
 * declined (that record stays, so they cannot simply ask again). A cancelled
 * event can still be left. A freed spot is released only when the person was
 * going.
 */
export async function leaveEvent(email: string, uid: string) {
  const attendee = await findByEmail(email);

  return db.transaction(async (tx) => {
    const event = await lockEvent(tx, publicEvent(uid));

    if (!event) {
      throw new AppError(STATUS_CODE.NOT_FOUND, STATUS_MESSAGE.EVENT_NOT_FOUND);
    }
    if (!attendee) {
      throw new AppError(STATUS_CODE.UNAUTHORIZED, STATUS_MESSAGE.UNAUTHORIZED);
    }
    if (event.startTime.getTime() < Date.now()) {
      throw new AppError(
        STATUS_CODE.CONFLICT,
        "This event has already started, so you can no longer leave it.",
      );
    }

    const [removed] = await tx
      .delete(eventRegistrations)
      .where(
        and(
          registrationOf(uid, attendee.id),
          ne(eventRegistrations.status, "declined"),
        ),
      )
      .returning({ status: eventRegistrations.status });
    if (!removed) {
      const declined = await findRegistration(
        registrationOf(uid, attendee.id),
        tx,
      );
      throw new AppError(
        declined ? STATUS_CODE.CONFLICT : STATUS_CODE.NOT_FOUND,
        declined
          ? "The organizer did not approve your request, so there is nothing to leave."
          : "You are not registered for this event.",
      );
    }

    if (removed.status === "going") await releaseSpot(tx, uid);
  });
}

function toAttendee(registration: IEventRegistration) {
  return {
    id: registration.id,
    name: registration.attendeeName,
    email: registration.attendeeEmail,
    joinedAt: registration.createdAt,
    status: registration.status,
    note: registration.note ?? null,
    decidedAt: registration.decidedAt ?? null,
    checkedIn: Boolean(registration.checkedInAt),
    checkedInAt: registration.checkedInAt ?? null,
  };
}

const oldestFirst = [
  asc(eventRegistrations.createdAt),
  asc(eventRegistrations.id),
];

/**
 * The organizer's attendee list for one event (PG-6): one page of
 * registrations oldest first, narrowed to one status (going by default, PG-14)
 * and optionally by a literal search on name or email, plus overall totals for
 * every status. Only the hosting organization can read it; the public never
 * sees attendee identities.
 */
export async function listAttendees(
  email: string,
  uid: string,
  query: {
    search?: string;
    status: RegistrationStatus | "all";
    skip: number;
    limit: number;
  },
) {
  const event = await findManagedEvent(email, uid);

  const conditions: Array<SQL | undefined> = [
    eq(eventRegistrations.eventUid, uid),
  ];
  if (query.status !== "all") {
    conditions.push(eq(eventRegistrations.status, query.status));
  }
  if (query.search) {
    const term = containsPattern(query.search);
    conditions.push(
      or(
        ilike(eventRegistrations.attendeeName, term),
        ilike(eventRegistrations.attendeeEmail, term),
      ),
    );
  }
  const where = and(...conditions);

  const [rows, matching, grouped, checkedIn] = await Promise.all([
    db
      .select()
      .from(eventRegistrations)
      .where(where)
      .orderBy(...oldestFirst)
      .offset(query.skip)
      .limit(query.limit),
    db.$count(eventRegistrations, where),
    db
      .select({ status: eventRegistrations.status, total: count() })
      .from(eventRegistrations)
      .where(eq(eventRegistrations.eventUid, uid))
      .groupBy(eventRegistrations.status),
    db.$count(
      eventRegistrations,
      and(
        eq(eventRegistrations.eventUid, uid),
        eq(eventRegistrations.status, "going"),
        isNotNull(eventRegistrations.checkedInAt),
      ),
    ),
  ]);
  const countOf = (status: RegistrationStatus) =>
    grouped.find((row) => row.status === status)?.total ?? 0;

  return {
    event,
    data: rows.map((row) => toAttendee(toRegistration(row))),
    total: matching,
    summary: {
      registered: countOf("going"),
      checkedIn,
      pending: countOf("pending"),
      waitlisted: countOf("waitlisted"),
      declined: countOf("declined"),
    },
  };
}

/** One CSV cell: quoted, and neutralized if a spreadsheet would run it. */
function csvCell(value: string) {
  // A leading = + - @ tab or CR makes Excel and Sheets treat the cell as a
  // formula, and a name or email is attacker-controlled text.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * Every registration for an event as CSV, for the host (PG-6): people going,
 * asking to join, on the waitlist and declined, told apart by the Status column.
 */
export async function exportAttendeesCsv(email: string, uid: string) {
  await findManagedEvent(email, uid);

  const rows = await db
    .select()
    .from(eventRegistrations)
    .where(eq(eventRegistrations.eventUid, uid))
    .orderBy(...oldestFirst);

  const header = [
    "Name",
    "Email",
    "Registered at",
    "Checked in",
    "Checked in at",
    "Status",
    "Note",
  ];
  const lines = rows.map((row) => {
    const attendee = toAttendee(toRegistration(row));
    return [
      attendee.name,
      attendee.email,
      attendee.joinedAt.toISOString(),
      attendee.checkedIn ? "Yes" : "No",
      attendee.checkedInAt ? attendee.checkedInAt.toISOString() : "",
      attendee.status,
      attendee.note ?? "",
    ]
      .map(csvCell)
      .join(",");
  });
  return [header.map(csvCell).join(","), ...lines].join("\r\n") + "\r\n";
}

const registrationNotFound = () =>
  new AppError(STATUS_CODE.NOT_FOUND, "Registration not found.");

/**
 * Marks one attendee as checked in or not (PG-6). Host only. `409` for a
 * cancelled event and for a person who is not going, `404` if the registration
 * is not for this event. Checking in someone already checked in keeps the
 * original time.
 */
export async function setCheckIn(
  email: string,
  uid: string,
  registrationId: string,
  checkedIn: boolean,
) {
  await findManagedEvent(email, uid);
  const byId = registrationById(uid, registrationId);

  return db.transaction(async (tx) => {
    const event = await lockEvent(tx, eq(events.uid, uid));
    if (event?.status === "cancelled") {
      throw new AppError(
        STATUS_CODE.CONFLICT,
        "A cancelled event has no check-in.",
      );
    }

    const registration = await findRegistration(byId, tx);
    if (!registration) throw registrationNotFound();
    if (registration.status !== "going") {
      throw new AppError(
        STATUS_CODE.CONFLICT,
        "Only people who are going can be checked in.",
      );
    }
    if (checkedIn === Boolean(registration.checkedInAt)) {
      return toAttendee(registration);
    }

    const [row] = await tx
      .update(eventRegistrations)
      .set({ checkedInAt: checkedIn ? new Date() : null })
      .where(byId)
      .returning();
    return toAttendee(toRegistration(row));
  });
}

/**
 * The organizer approves a request or promotes someone off the waitlist
 * (PG-4, PG-14): the person becomes going and takes a spot, past the capacity
 * if the event is full (the limit is soft). Also reverses a decline. Host only;
 * `409` for a cancelled or ended event, `404` for an unknown registration.
 * Approving someone already going changes nothing and sends nothing.
 */
export async function approveRegistration(
  email: string,
  uid: string,
  registrationId: string,
) {
  await findManagedEvent(email, uid);

  return transactionWithEmails(async (tx, queueEmail) => {
    const event = await lockEvent(tx, eq(events.uid, uid));
    if (!event) throw eventChanged();
    assertEventStillOpen(event, "decide");

    const moved = await moveToGoing(tx, uid, registrationId);
    const registration =
      moved ??
      (await findRegistration(registrationById(uid, registrationId), tx));
    if (!registration) throw registrationNotFound();

    const attendee = toAttendee(registration);
    if (moved) {
      await queueEmail({
        kind: "join-confirmation",
        event: (await findEvent(eq(events.uid, uid), tx)) ?? event,
        attendee,
      });
    }
    return attendee;
  });
}

/**
 * The organizer declines a request, a waitlisted person, or removes someone
 * who was going (PG-4, PG-14). The record stays as `declined`, so the person
 * cannot ask again unless the organizer approves them later. A freed spot is
 * released when the person was going, and their check-in is cleared. Host only;
 * `409` for a cancelled event, `404` for an unknown registration. The person is
 * told, unless they were already declined, which changes nothing.
 */
export async function declineRegistration(
  email: string,
  uid: string,
  registrationId: string,
) {
  await findManagedEvent(email, uid);
  const byId = registrationById(uid, registrationId);

  return transactionWithEmails(async (tx, queueEmail) => {
    const event = await lockEvent(tx, eq(events.uid, uid));
    if (!event) throw eventChanged();
    assertEventStillOpen(event, "decide");

    const current = await findRegistration(byId, tx);
    if (!current) throw registrationNotFound();
    if (current.status === "declined") return toAttendee(current);

    const [row] = await tx
      .update(eventRegistrations)
      .set({ status: "declined", decidedAt: new Date(), checkedInAt: null })
      .where(byId)
      .returning();
    if (current.status === "going") await releaseSpot(tx, uid);

    const attendee = toAttendee(toRegistration(row));
    await queueEmail({
      kind: "declined",
      event,
      attendee,
      previousStatus: current.status,
    });
    return attendee;
  });
}

function toInvite(invite: typeof eventInvites.$inferSelect) {
  return {
    id: invite.id,
    email: invite.email,
    invitedAt: invite.createdAt,
    joined: Boolean(invite.usedAt),
  };
}

/**
 * The organizer invites people by email (PG-4). An invited person must sign in
 * with that exact email; the invite lets them join on any access level and past
 * the capacity. Emails already invited, or already registered for the event, are
 * skipped and reported. `409` for a draft, a cancelled event, one that has
 * started (joining closes then, so an invite could not be used) or ended, or when
 * the event would pass its invite limit.
 */
export async function inviteByEmail(
  email: string,
  uid: string,
  emails: string[],
) {
  await findManagedEvent(email, uid);

  return transactionWithEmails(async (tx, queueEmail) => {
    // Locked, so two requests cannot pass the invite limit together.
    const event = await lockEvent(tx, eq(events.uid, uid));
    if (!event) throw eventChanged();
    if (event.status === "cancelled") {
      throw new AppError(STATUS_CODE.CONFLICT, "This event was cancelled.");
    }
    if (event.status === "draft") {
      throw new AppError(
        STATUS_CODE.CONFLICT,
        "Publish the event before inviting people.",
      );
    }
    if (event.startTime.getTime() < Date.now()) {
      throw new AppError(
        STATUS_CODE.CONFLICT,
        "This event has already started, so you can no longer invite people.",
      );
    }

    const existing = await tx
      .select({ email: eventInvites.email })
      .from(eventInvites)
      .where(eq(eventInvites.eventUid, uid));
    const registered = await tx
      .select({ email: eventRegistrations.attendeeEmail })
      .from(eventRegistrations)
      .where(
        and(
          eq(eventRegistrations.eventUid, uid),
          inArray(sql`lower(${eventRegistrations.attendeeEmail})`, emails),
        ),
      );
    const invited = new Set(existing.map((row) => row.email));
    const registeredEmails = new Set(
      registered.map((row) => row.email.toLowerCase()),
    );

    const skipped: {
      email: string;
      reason: "already-invited" | "already-registered";
    }[] = [];
    const fresh: string[] = [];
    for (const address of emails) {
      if (invited.has(address))
        skipped.push({ email: address, reason: "already-invited" });
      else if (registeredEmails.has(address))
        skipped.push({ email: address, reason: "already-registered" });
      else fresh.push(address);
    }

    if (invited.size + fresh.length > EVENT_INVITES_PER_EVENT_MAX) {
      throw new AppError(
        STATUS_CODE.CONFLICT,
        `You can invite up to ${EVENT_INVITES_PER_EVENT_MAX} people to one event.`,
      );
    }

    if (fresh.length > 0) {
      // An invitation goes to an address its owner did not give us, so it is
      // capped per account and overall. Refusing here rolls the counts back.
      const withinAccount = await spendDailyBudget(
        tx,
        `invitations:${email}`,
        DAILY_LIMITS.invitationsPerAccount,
        fresh.length,
      );
      const withinAll =
        withinAccount &&
        (await spendDailyBudget(
          tx,
          "invitations",
          DAILY_LIMITS.invitations,
          fresh.length,
        ));
      if (!withinAll) {
        throw new AppError(
          STATUS_CODE.TOO_MANY_REQUESTS,
          "The daily invitation limit has been reached. Invite fewer people, or try again tomorrow.",
        );
      }
      await tx.insert(eventInvites).values(
        fresh.map((address) => ({
          eventUid: uid,
          email: address,
          invitedBy: email,
        })),
      );
    }
    // One email per new invite.
    for (const to of fresh) {
      await queueEmail({ kind: "invitation", event, to });
    }

    return { invited: fresh, skipped };
  });
}

/** Every invite for an event (PG-4), newest first. Host only. */
export async function listInvites(email: string, uid: string) {
  await findManagedEvent(email, uid);
  const rows = await db
    .select()
    .from(eventInvites)
    .where(eq(eventInvites.eventUid, uid))
    .orderBy(desc(eventInvites.createdAt), desc(eventInvites.id));
  return rows.map(toInvite);
}

/**
 * Takes an invite back (PG-4). Host only. `404` for an unknown invite, `409` once
 * the person has joined through it (they are an attendee by then; decline them
 * from the attendee list instead).
 */
export async function revokeInvite(
  email: string,
  uid: string,
  inviteId: string,
) {
  await findManagedEvent(email, uid);
  const byId = and(
    eq(eventInvites.id, inviteId),
    eq(eventInvites.eventUid, uid),
  );

  // Only an unused invite goes, decided in one statement.
  const removed = await db
    .delete(eventInvites)
    .where(and(byId, isNull(eventInvites.usedAt)))
    .returning({ id: eventInvites.id });
  if (removed.length > 0) return;

  const [used] = await db
    .select({ id: eventInvites.id })
    .from(eventInvites)
    .where(byId);
  if (!used) {
    throw new AppError(STATUS_CODE.NOT_FOUND, "Invite not found.");
  }
  throw new AppError(
    STATUS_CODE.CONFLICT,
    "This person already joined through the invite. Decline them from the attendee list instead.",
  );
}

/**
 * The authenticated person's standing for one event (PG-14): `status` is
 * `going`, `pending`, `waitlisted`, `declined` or `none`, and `invited` says an
 * unused invitation exists for their email. `joined` stays true only for going.
 */
export async function getRegistrationStatus(email: string, uid: string) {
  const event = await findPublicByUid(uid);
  if (!event) {
    throw new AppError(STATUS_CODE.NOT_FOUND, STATUS_MESSAGE.EVENT_NOT_FOUND);
  }

  const attendee = await requireAccount(email);

  const registration = await findRegistration(registrationOf(uid, attendee.id));
  if (registration) {
    const { status } = registration;
    return { joined: status === "going", status, invited: false };
  }

  const invited = await findInvite(db, uid, attendee.email);
  return { joined: false, status: "none" as const, invited: Boolean(invited) };
}
