import { db } from "../../src/config/database";
import { jobs } from "../../src/modules/jobs/job.model";
import { buildTestApp } from "../helpers/test-app";
import { Agent, eventBody, signUp } from "./helpers";

const app = buildTestApp();

const people = (count: number) =>
  Promise.all(
    Array.from({ length: count }, (_, index) =>
      signUp(app, `person${index}@example.com`),
    ),
  );

async function hostWith(changes: Record<string, unknown>): Promise<Agent> {
  const host = await signUp(app, "host@example.com", "organization");
  await host
    .post("/events/create")
    .send(eventBody("cleanup", changes))
    .expect(201);
  return host;
}

describe("registrations", () => {
  it("gives eight people racing for two spots exactly two", async () => {
    const host = await hostWith({ capacity: 2, waitlistEnabled: false });
    const everyone = await people(8);

    const results = await Promise.all(
      everyone.map((person) => person.post("/events/cleanup/join")),
    );

    const codes = results.map((result) => result.status).sort();
    expect(codes).toEqual([201, 201, 409, 409, 409, 409, 409, 409]);
    const { body } = await host.get("/events?uid=cleanup");
    expect(body.registrationCount).toBe(2);
  });

  it("waitlists, promotes, checks in, declines and releases spots", async () => {
    const host = await hostWith({ capacity: 1 });
    const [first, second] = await people(2);

    await first.post("/events/cleanup/join").expect(201);
    await first.post("/events/cleanup/join").expect(200);
    const waiting = await second.post("/events/cleanup/join").expect(201);
    expect(waiting.body.status).toBe("waitlisted");

    const list = await host
      .get("/events/cleanup/attendees?status=waitlisted")
      .expect(200);
    const waitingId = list.body.data[0].id;
    await host
      .post(`/events/cleanup/attendees/${waitingId}/approve`)
      .expect(200);
    await host
      .patch(`/events/cleanup/attendees/${waitingId}`)
      .send({ checkedIn: true })
      .expect(200);
    await host
      .post(`/events/cleanup/attendees/${waitingId}/decline`)
      .expect(200);
    await first.delete("/events/cleanup/registration").expect(200);

    const after = await host.get("/events/cleanup/attendees?status=all");
    expect(after.body.summary).toMatchObject({
      registered: 0,
      checkedIn: 0,
      declined: 1,
    });
    const event = await host.get("/events?uid=cleanup");
    expect(event.body.registrationCount).toBe(0);
    await host.get("/events/cleanup/attendees/export").expect(200);
  });

  it("lets only invited people into an invite-only event", async () => {
    const host = await hostWith({ access: "invite" });
    const [person] = await people(1);
    await person.post("/events/cleanup/join").expect(403);

    await host
      .post("/events/cleanup/invites")
      .send({ emails: ["person0@example.com"] })
      .expect(201);
    const invitations = await person.get("/events/invitations").expect(200);
    expect(invitations.body.pagination.total).toBe(1);
    await person.post("/events/cleanup/join").expect(201);

    const mine = await person.get("/events/mine").expect(200);
    expect(mine.body.data[0]).toMatchObject({
      uid: "cleanup",
      registrationStatus: "going",
    });
  });

  it("queues the emails with the change they report", async () => {
    const host = await hostWith({});
    const [person] = await people(1);
    await db.delete(jobs);

    await person.post("/events/cleanup/join").expect(201);
    await host.post("/events/cleanup/cancel").expect(200);

    const queued = await db.select().from(jobs);
    // The confirmation, the organizer notice and the cancellation.
    expect(queued).toHaveLength(3);
    expect(queued.every((job) => job.kind === "email")).toBe(true);
  });
});
