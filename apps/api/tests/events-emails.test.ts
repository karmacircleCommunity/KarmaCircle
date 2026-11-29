import { db } from "../src/config/database";
import { env } from "../src/config/env";
import { eventRegistrations } from "../src/modules/events/event.model";
import * as jobService from "../src/modules/jobs/job.service";
import { jobs } from "../src/modules/jobs/job.model";
import { users } from "../src/modules/users/user.model";
import { buildTestApp } from "./helpers/test-app";
import { DAY_MS, HOUR_MS, eventApi, eventTimes, venue } from "./helpers/events";
import {
  MISSING_ID,
  addressesOf,
  changeEvent,
  clearEmails,
  emailsOf,
} from "./helpers/records";

const app = buildTestApp();
const api = eventApi(app);

/** What an update email says moved. */
const changesIn = (html: string) => ({
  time: html.includes("New time:"),
  mode: html.includes("New format:"),
  venue: html.includes("New venue:"),
  meetingLink: html.includes("New meeting link"),
});

afterEach(() => jest.restoreAllMocks());

/**
 * An approval event with one spot: one person going, one pending, one
 * waitlisted and one declined.
 */
async function seed(uid = "mail-event", overrides = {}) {
  const host = await api.signupHost();
  await api
    .create(host, uid, { access: "approval", capacity: 1, ...overrides })
    .expect(201);
  const cookies: Record<string, string> = {};
  for (const who of ["going", "pending", "declined", "waiting"]) {
    cookies[who] = await api.signup(`${who}@example.com`, `${who} person`);
  }
  for (const who of ["going", "pending", "declined"]) {
    await api.join(cookies[who], uid).expect(201);
  }
  await api.decide(host, uid, "declined@example.com", "decline");
  await api.decide(host, uid, "going@example.com", "approve");
  await api.join(cookies.waiting, uid).expect(201);
  await clearEmails();
  return { host, cookies, uid };
}

describe("Cancelling an event", () => {
  it("emails everyone going, pending or waitlisted, once each", async () => {
    const { host, uid } = await seed();

    await api.as(host, "post", `/events/${uid}/cancel`).expect(200);

    expect(await addressesOf("cancellation")).toEqual([
      "going@example.com",
      "pending@example.com",
      "waiting@example.com",
    ]);
    const [first] = await emailsOf("cancellation");
    expect(first.subject).toBe("Beach clean-up drive was cancelled");
  });

  it("sends nothing more for a second cancel, even a simultaneous one", async () => {
    const { host, uid } = await seed();

    const both = await Promise.all([
      api.as(host, "post", `/events/${uid}/cancel`),
      api.as(host, "post", `/events/${uid}/cancel`),
    ]);
    expect(both.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(await emailsOf("cancellation")).toHaveLength(3);

    await api.as(host, "post", `/events/${uid}/cancel`).expect(409);
    expect(await emailsOf("cancellation")).toHaveLength(3);
  });

  it("does not cancel when the emails cannot be queued", async () => {
    const { host, uid } = await seed();
    jest
      .spyOn(jobService, "enqueueEmail")
      .mockRejectedValueOnce(new Error("queue unavailable"));

    const res = await api.as(host, "post", `/events/${uid}/cancel`);

    expect(res.status).toBe(500);
    expect((await api.stored(uid)).status).toBe("published");
    expect(await emailsOf("cancellation")).toEqual([]);
  });

  it("splits a long list into jobs of at most 100 messages", async () => {
    const host = await api.signupHost();
    await api.create(host, "big-event").expect(201);
    const accounts = await db
      .insert(users)
      .values(
        Array.from({ length: 230 }, (_, i) => ({
          email: `many${i}@example.com`,
          userName: `many${i}`,
          password: "not-a-password-hash",
        })),
      )
      .returning({ id: users.id, email: users.email });
    await db.insert(eventRegistrations).values(
      accounts.map((account) => ({
        eventUid: "big-event",
        userId: account.id,
        attendeeEmail: account.email,
        attendeeName: account.email,
      })),
    );
    await clearEmails();

    await api.as(host, "post", "/events/big-event/cancel").expect(200);

    const queued = await db.select().from(jobs);
    expect(
      queued
        .map((job) => (job.payload as { messages: unknown[] }).messages.length)
        .sort((a, b) => b - a),
    ).toEqual([100, 100, 30]);
    expect(await emailsOf("cancellation")).toHaveLength(230);
  });
});

describe("Editing a published event", () => {
  const none = { time: false, mode: false, venue: false, meetingLink: false };
  const later = () => eventTimes(3 * DAY_MS);

  it.each([
    ["a new start and end", later(), { time: true }],
    [
      "a new end time",
      { endTime: new Date(Date.now() + 2 * DAY_MS).toISOString() },
      { time: true },
    ],
    [
      "a new meeting link",
      { platformLink: "https://meet.example.com/new" },
      { meetingLink: true },
    ],
    [
      "a move to a venue",
      { mode: "Offline", ...venue },
      { mode: true, venue: true },
    ],
    [
      "a venue added beside the link",
      { mode: "Hybrid", ...venue },
      { mode: true, venue: true },
    ],
  ])("tells only the people going about %s", async (_label, body, changed) => {
    const { host, uid } = await seed();

    await api.patch(host, uid, body).expect(200);

    expect(await addressesOf("update")).toEqual(["going@example.com"]);
    const [message] = await emailsOf("update");
    expect(message.html).toContain("Hi going person,");
    expect(changesIn(message.html)).toEqual({ ...none, ...changed });
  });

  it.each(["address", "city", "state", "country"])(
    "tells the people going about a new %s",
    async (field) => {
      const { host, uid } = await seed("venue-event", {
        mode: "Offline",
        ...venue,
      });

      await api.patch(host, uid, { [field]: "Somewhere else" }).expect(200);

      expect(await addressesOf("update")).toEqual(["going@example.com"]);
      const [message] = await emailsOf("update");
      expect(changesIn(message.html)).toEqual({ ...none, venue: true });
    },
  );

  it("reports a hybrid event going online as a change of format only", async () => {
    const { host, uid } = await seed("hybrid-event", {
      mode: "Hybrid",
      ...venue,
    });

    await api.patch(host, uid, { mode: "Online" }).expect(200);
    const [message] = await emailsOf("update");
    expect(changesIn(message.html)).toEqual({ ...none, mode: true });
  });

  it("says nothing when nothing an attendee plans around changed", async () => {
    const { host, uid } = await seed();
    const saved = await api.stored(uid);

    for (const body of [
      { name: "A renamed clean-up drive" },
      { description: "A different description of the same drive" },
      { coverImage: "https://example.com/other.png" },
      { platform: "Google Meet" },
      { capacity: 5 },
      { timezone: "Asia/Kolkata" },
      // Sent again, unchanged.
      {
        mode: saved.mode,
        platformLink: saved.platformLink,
        startTime: saved.startTime.toISOString(),
        endTime: saved.endTime.toISOString(),
      },
      // A venue field an online event ignores.
      { city: "Pune" },
    ]) {
      await api.patch(host, uid, body).expect(200);
    }
    expect(await emailsOf("update")).toEqual([]);
  });

  it("ignores a difference of seconds", async () => {
    const start = new Date(Date.now() + DAY_MS);
    start.setSeconds(10, 0);
    const end = new Date(start.getTime() + 2 * HOUR_MS);
    const { host, uid } = await seed("seconds-event", {
      startTime: start.toISOString(),
      endTime: end.toISOString(),
    });

    await api
      .patch(host, uid, {
        startTime: new Date(start.getTime() + 5_000).toISOString(),
      })
      .expect(200);
    expect(await emailsOf("update")).toEqual([]);
  });

  it("says nothing about a draft, or an edit that was refused", async () => {
    const host = await api.signupHost();
    await api.create(host, "quiet-draft", { status: "draft" }).expect(201);
    await api.patch(host, "quiet-draft", later()).expect(200);

    await api.create(host, "refused-edit").expect(201);
    const person = await api.signup("person@example.com", "Person");
    await api.join(person, "refused-edit").expect(201);
    await api
      .patch(host, "refused-edit", { ...later(), platformLink: "" })
      .expect(400);

    expect(await emailsOf("update")).toEqual([]);
  });
});

describe("Declining a person", () => {
  it.each([
    ["pending", "not-approved"],
    ["waiting", "not-approved"],
    ["going", "removed"],
  ] as const)("emails the %s person once", async (who, kind) => {
    const { host, uid } = await seed();
    const email = `${who}@example.com`;

    await api.decide(host, uid, email, "decline");
    const again = await api.decide(host, uid, email, "decline");

    expect(again.status).toBe(200);
    expect(await addressesOf("removed", "not-approved")).toEqual([email]);
    expect(await addressesOf(kind)).toEqual([email]);
  });

  it("says nothing when the person was already declined", async () => {
    const { host, uid } = await seed();
    await api.decide(host, uid, "declined@example.com", "decline");
    expect(await emailsOf("removed", "not-approved")).toEqual([]);
  });

  it("says nothing when the decline is refused", async () => {
    const { host, uid } = await seed();
    await api
      .as(host, "post", `/events/${uid}/attendees/${MISSING_ID}/decline`)
      .expect(404);
    expect(await emailsOf("removed", "not-approved")).toEqual([]);
  });
});

describe("A new request", () => {
  async function open(uid: string, overrides: Record<string, unknown>) {
    const host = await api.signupHost();
    await api.create(host, uid, overrides).expect(201);
    return {
      first: await api.signup("first@example.com", "First Person"),
      second: await api.signup("second@example.com", "Second Person"),
    };
  }

  it("emails the organizer about a pending request, once", async () => {
    const { first } = await open("ask", { access: "approval" });
    await clearEmails();

    await api.join(first, "ask", { note: "Please" }).expect(201);
    await api.join(first, "ask").expect(200);

    const notices = await emailsOf("request");
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({
      to: "host@example.com",
      subject: "First Person asked to join Beach clean-up drive",
    });
    expect(await emailsOf("organizer-joined", "confirmation")).toEqual([]);
  });

  it.each(["open", "approval"])(
    "emails the organizer about the waitlist of a full %s event",
    async (access) => {
      const { first, second } = await open("full", { access, capacity: 1 });
      if (access === "approval") {
        // Fill the one spot, so the next person is waitlisted.
        await changeEvent("full", { registrationCount: 1 });
      } else {
        await api.join(first, "full").expect(201);
        expect(await emailsOf("request", "waitlist")).toEqual([]);
      }

      await api.join(second, "full").expect(201);

      const notices = await emailsOf("waitlist");
      expect(notices).toHaveLength(1);
      expect(notices[0]).toMatchObject({
        to: "host@example.com",
        subject: "Second Person joined the waitlist for Beach clean-up drive",
      });
    },
  );

  it("sends no request notice for a person who goes straight in", async () => {
    const { first } = await open("straight", {});
    await api.join(first, "straight").expect(201);

    expect(await emailsOf("request", "waitlist")).toEqual([]);
    expect(await emailsOf("organizer-joined")).toHaveLength(1);
  });
});

describe("What a join says about its confirmation email", () => {
  const originalNodeEnv = env.NODE_ENV;
  afterEach(() => {
    env.NODE_ENV = originalNodeEnv;
  });

  async function openEvent() {
    const host = await api.signupHost();
    await api.create(host, "confirm").expect(201);
    return api.signup("joiner@example.com", "Joiner Person");
  }

  it("reports it as sent when it is queued in production", async () => {
    const joiner = await openEvent();
    env.NODE_ENV = "production";

    const res = await api.join(joiner, "confirm").expect(201);

    expect(res.body).toMatchObject({ emailSent: true, emailFailed: false });
  });

  it("queues it outside production without calling it sent or failed", async () => {
    const joiner = await openEvent();

    const res = await api.join(joiner, "confirm").expect(201);

    expect(res.body).toMatchObject({ emailSent: false, emailFailed: false });
    expect(await addressesOf("confirmation")).toEqual(["joiner@example.com"]);
  });

  it("reports nothing sent for a second join", async () => {
    const joiner = await openEvent();
    await api.join(joiner, "confirm").expect(201);
    env.NODE_ENV = "production";

    const res = await api.join(joiner, "confirm").expect(200);

    expect(res.body).toMatchObject({ emailSent: false, emailFailed: false });
  });
});
