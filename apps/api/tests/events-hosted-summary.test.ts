import { db } from "../src/config/database";
import { eventRegistrations } from "../src/modules/events/event.model";
import { findHostedSummary } from "../src/modules/events/event.service";
import { ensureAccount, insertEvent } from "./helpers/records";

describe("Hosted event summary", () => {
  it("counts only going attendees across the host's published events", async () => {
    const start = new Date("2030-01-10T10:00:00Z");
    await insertEvent({ uid: "first", organizerHandle: "host", startTime: start });
    await insertEvent({
      uid: "second",
      organizerHandle: "host",
      startTime: new Date("2030-01-11T10:00:00Z"),
    });
    await insertEvent({
      uid: "draft",
      organizerHandle: "host",
      startTime: start,
      status: "draft",
    });
    await insertEvent({ uid: "other", organizerHandle: "other-host", startTime: start });

    const entries = [
      { eventUid: "first", status: "going" },
      { eventUid: "second", status: "going" },
      { eventUid: "second", status: "pending" },
      { eventUid: "second", status: "waitlisted" },
      { eventUid: "second", status: "declined" },
      { eventUid: "draft", status: "going" },
      { eventUid: "other", status: "going" },
    ] as const;

    for (const [index, entry] of entries.entries()) {
      const email = `attendee-${index}@example.com`;
      const account = await ensureAccount(email);
      await db.insert(eventRegistrations).values({
        ...entry,
        userId: account.id,
        attendeeEmail: email,
        attendeeName: `Attendee ${index}`,
      });
    }

    const summary = await findHostedSummary("host", 1);
    expect(summary.registrationTotal).toBe(2);
    expect(summary.events).toHaveLength(1);
    expect(summary.events[0]).toMatchObject({ uid: "second", registrations: 1 });
  });
});
