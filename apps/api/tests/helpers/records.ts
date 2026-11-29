/**
 * Direct access to the test database, for the few things a test cannot do
 * through the API: seeding an event in the past, reading a stored row, or
 * seeing which emails were queued.
 */
import { SQL, and, asc, eq } from "drizzle-orm";
import { db } from "../../src/config/database";
import {
  IEvent,
  eventInvites,
  eventRegistrations,
  events,
} from "../../src/modules/events/event.model";
import { findByUid } from "../../src/modules/events/event.service";
import { jobs } from "../../src/modules/jobs/job.model";
import type { EmailMessage } from "../../src/modules/jobs/job.service";
import { organizations } from "../../src/modules/organizations/organization.model";
import { users } from "../../src/modules/users/user.model";
import { findByEmail } from "../../src/modules/users/user.service";

/** A well-formed id that matches no row. */
export const MISSING_ID = "00000000-0000-4000-8000-000000000000";

/** The account with this email, created with no usable password if absent. */
export async function ensureAccount(
  email: string,
  values: Partial<typeof users.$inferInsert> = {},
) {
  await db
    .insert(users)
    .values({
      email,
      userName: email.split("@")[0],
      password: "not-a-password-hash",
      ...values,
    })
    .onConflictDoNothing({ target: users.email });
  const account = await findByEmail(email);
  if (!account) throw new Error(`no account for ${email}`);
  return account;
}

/** The organization `handle`, with its login, created if absent. */
export async function ensureOrganization(handle: string) {
  const email = `${handle}@seed.example.com`;
  await ensureAccount(email, { userName: handle, userType: "organization" });
  await db
    .insert(organizations)
    .values({ handle, name: handle, ownerEmail: email })
    .onConflictDoNothing({ target: organizations.handle });
}

type EventInsert = typeof events.$inferInsert;

/**
 * Writes an event straight to the table, for the starts the create route
 * refuses. Its organization is created if it does not exist.
 */
export async function insertEvent(
  values: Partial<EventInsert> & { uid: string; startTime: Date },
) {
  const organizerHandle = values.organizerHandle ?? "seed-host";
  await ensureOrganization(organizerHandle);
  const endTime =
    values.endTime ?? new Date(values.startTime.getTime() + 2 * 3_600_000);
  await db.insert(events).values({
    name: `Event ${values.uid}`,
    description: "A seeded event for the tests",
    hostUsername: organizerHandle,
    hostName: "Seed Host",
    mode: "Online",
    startDate: values.startTime,
    endDate: endTime,
    ...values,
    endTime,
    organizerHandle,
  });
}

/** The stored event, meeting link included. */
export async function storedEvent(uid: string): Promise<IEvent> {
  const event = await findByUid(uid);
  if (!event) throw new Error(`no event ${uid}`);
  return event;
}

export async function changeEvent(uid: string, values: Partial<EventInsert>) {
  await db.update(events).set(values).where(eq(events.uid, uid));
}

export function countEvents(uid?: string) {
  return db.$count(events, uid ? eq(events.uid, uid) : undefined);
}

interface RegistrationQuery {
  uid?: string;
  email?: string;
  id?: string;
}

function registrationFilter({ uid, email, id }: RegistrationQuery) {
  const conditions: SQL[] = [];
  if (uid) conditions.push(eq(eventRegistrations.eventUid, uid));
  if (email) conditions.push(eq(eventRegistrations.attendeeEmail, email));
  if (id) conditions.push(eq(eventRegistrations.id, id));
  return and(...conditions);
}

export async function findRegistration(query: RegistrationQuery) {
  const [row] = await db
    .select()
    .from(eventRegistrations)
    .where(registrationFilter(query))
    .limit(1);
  return row;
}

export function countRegistrations(query: RegistrationQuery = {}) {
  return db.$count(eventRegistrations, registrationFilter(query));
}

/** Registers `attendeeEmail` directly, creating the account if absent. */
export async function insertRegistration(values: {
  eventUid: string;
  attendeeEmail: string;
  attendeeName: string;
}) {
  const account = await ensureAccount(values.attendeeEmail);
  await db.insert(eventRegistrations).values({ ...values, userId: account.id });
}

export async function findInvite(query: { uid?: string; email?: string }) {
  const conditions: SQL[] = [];
  if (query.uid) conditions.push(eq(eventInvites.eventUid, query.uid));
  if (query.email) conditions.push(eq(eventInvites.email, query.email));
  const [row] = await db
    .select()
    .from(eventInvites)
    .where(and(...conditions))
    .limit(1);
  return row;
}

export function countInvites() {
  return db.$count(eventInvites);
}

export async function insertInvite(values: typeof eventInvites.$inferInsert) {
  await db.insert(eventInvites).values(values);
}

/** Each kind of email, told apart by its subject. */
const SUBJECTS = {
  setup: /^Finish your KarmaCircle organization details$/,
  confirmation: /^You're going to /,
  "organizer-joined": / joined (?!the waitlist for )/,
  request: / asked to join /,
  waitlist: / joined the waitlist for /,
  invitation: /^You're invited to /,
  cancellation: / was cancelled$/,
  update: / has changed$/,
  removed: /^Your place at .* was removed$/,
  "not-approved": /^Your request to join .* was not approved$/,
};

export type EmailKind = keyof typeof SUBJECTS;

/** Every message queued for the worker, oldest first. */
export async function queuedEmails(): Promise<EmailMessage[]> {
  const rows = await db.select().from(jobs).orderBy(asc(jobs.id));
  return rows.flatMap(
    (row) => (row.payload as { messages: EmailMessage[] }).messages,
  );
}

/** The queued messages of one or more kinds. */
export async function emailsOf(...kinds: EmailKind[]) {
  return (await queuedEmails()).filter((message) =>
    kinds.some((kind) => SUBJECTS[kind].test(message.subject)),
  );
}

/** Who the queued messages of these kinds go to, sorted. */
export async function addressesOf(...kinds: EmailKind[]) {
  return (await emailsOf(...kinds)).map((message) => message.to).sort();
}

/** Forgets what has been queued so far. */
export async function clearEmails() {
  await db.delete(jobs);
}
