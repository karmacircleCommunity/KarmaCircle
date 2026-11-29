/** The read paths worth timing, each calling the service the route calls. */
import { pool } from "../../src/config/database";
import * as events from "../../src/modules/events/event.service";
import * as organizations from "../../src/modules/organizations/organization.service";
import * as payments from "../../src/modules/payments/payment.service";

const page = (number: number, limit = 12) => ({
  skip: (number - 1) * limit,
  limit,
});

const HOST = "perf-1@perf.example.com";
type Scenario = [string, () => Promise<unknown>];

/** The seeded person with several hundred registrations. */
async function findBusyPerson(): Promise<string> {
  const { rows } = await pool.query<{ email: string }>(
    `select attendee_email as email from event_registrations
     group by attendee_email order by count(*) desc, attendee_email limit 1`,
  );
  // The large event gives 5000 people one registration each, so the busiest
  // account is the one seeded to be busy.
  return rows[0].email;
}

export async function scenarios(): Promise<Scenario[]> {
  const BUSY_PERSON = await findBusyPerson();
  return [
    ["directory", () => events.findAll({}, page(1))],
    ["upcoming", () => events.findAll({ period: "upcoming" }, page(1))],
    [
      "upcoming page 200",
      () => events.findAll({ period: "upcoming" }, page(200)),
    ],
    ["past", () => events.findAll({ period: "past" }, page(1))],
    [
      "upcoming by kind",
      () => events.findAll({ period: "upcoming", type: "workshop" }, page(1)),
    ],
    [
      "upcoming by mode and access",
      () =>
        events.findAll(
          { period: "upcoming", mode: "Online", access: "invite" },
          page(1),
        ),
    ],
    [
      "event search",
      () => events.findAll({ period: "upcoming", search: "harbour" }, page(1)),
    ],
    [
      "event search rare",
      () => events.findAll({ search: "day 4242" }, page(1)),
    ],
    [
      "organization events",
      () =>
        events.findAll({ host: "perf-1" }, page(1, 100), {
          includeDrafts: true,
        }),
    ],
    [
      "organization upcoming",
      () => events.findAll({ host: "perf-2", period: "upcoming" }, page(1)),
    ],
    [
      "my events upcoming",
      () =>
        events.findForAttendee(BUSY_PERSON, { ...page(1), period: "upcoming" }),
    ],
    [
      "my events past",
      () => events.findForAttendee(BUSY_PERSON, { ...page(1), period: "past" }),
    ],
    ["my invitations", () => events.findInvitedFor(BUSY_PERSON, page(1))],
    [
      "attendees going",
      () =>
        events.listAttendees(HOST, "perf-event-1", {
          status: "going",
          ...page(1, 50),
        }),
    ],
    [
      "attendees waitlist",
      () =>
        events.listAttendees(HOST, "perf-event-1", {
          status: "waitlisted",
          ...page(1, 50),
        }),
    ],
    [
      "attendee search",
      () =>
        events.listAttendees(HOST, "perf-event-1", {
          status: "all",
          search: "Person 12",
          ...page(1, 50),
        }),
    ],
    ["attendee export", () => events.exportAttendeesCsv(HOST, "perf-event-1")],
    ["organization directory", () => organizations.findLive({}, page(1))],
    [
      "organization search",
      () => organizations.findLive({ search: "harbour" }, page(1)),
    ],
    [
      "organization search rare",
      () => organizations.findLive({ search: "Collective 1234" }, page(1)),
    ],
    [
      "organization by domain",
      () => organizations.findLive({ domain: "Shelter" }, page(1)),
    ],
    [
      "dashboard activity",
      () => organizations.findDashboardActivity("perf-1", HOST, new Date()),
    ],
    ["dashboard events", () => events.findHostedSummary("perf-1", 8)],
    ["dashboard support", () => payments.findSupportSummary("perf-1", 8)],
  ];
}
