const mockSend = jest.fn().mockResolvedValue({ error: null });

jest.mock("resend", () => ({
  Resend: jest.fn().mockImplementation(() => ({
    emails: { send: mockSend },
  })),
}));

import { Resend } from "resend";
import { env } from "../src/config/env";
import {
  clearResetOutbox,
  getLastResetUrl,
  renderEventCancellations,
  renderEventDecline,
  renderEventInvitation,
  renderEventJoinConfirmation,
  renderEventJoinOrganizerNotice,
  renderEventRequestOrganizerNotice,
  renderEventUpdates,
  renderOrganizationSetupReminder,
  sendPasswordResetEmail,
} from "../src/config/mailer";
import type { IEvent } from "../src/modules/events/event.model";

const originalNodeEnv = env.NODE_ENV;
const mockResend = jest.mocked(Resend);

describe("password reset email", () => {
  beforeEach(() => {
    env.NODE_ENV = "development";
    clearResetOutbox();
    mockResend.mockClear();
    mockSend.mockClear();
  });

  afterEach(() => {
    env.NODE_ENV = originalNodeEnv;
  });

  it("captures reset links outside production without calling Resend", async () => {
    const resetUrl = "http://localhost:3000/auth/reset-password/local-token";

    await sendPasswordResetEmail("random@example.test", resetUrl);

    expect(getLastResetUrl("random@example.test")).toBe(resetUrl);
    expect(mockResend).not.toHaveBeenCalled();
  });

  it("constructs Resend and sends mail in production", async () => {
    env.NODE_ENV = "production";

    await sendPasswordResetEmail(
      "member@example.com",
      "https://karmacircle.org/auth/reset-password/production-token",
    );

    expect(mockResend).toHaveBeenCalledTimes(1);
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it("throws when Resend refuses it", async () => {
    env.NODE_ENV = "production";
    mockSend.mockResolvedValueOnce({ error: { message: "rejected" } });

    await expect(
      sendPasswordResetEmail("member@example.com", "https://example.com/x"),
    ).rejects.toThrow();
  });
});

describe("queued emails", () => {
  const event = {
    uid: "river-drive",
    name: "River <Drive>",
    hostName: "Helping & Hands",
    mode: "Hybrid",
    timezone: "Asia/Kolkata",
    startTime: new Date("2030-05-01T04:30:00.000Z"),
    endTime: new Date("2030-05-01T06:30:00.000Z"),
    address: "12 <River> Road",
    city: "Guwahati",
    state: "Assam",
    country: "India",
    capacity: 10,
    registrationCount: 4,
    platformLink: "https://zoom.example.com/j/secret-123",
  } as IEvent;
  const allChanges = {
    time: true,
    mode: true,
    venue: true,
    meetingLink: true,
  };
  const attendee = "Ann <b>Attendee</b>";
  const ann = [{ email: "ann@example.com", name: attendee }];

  const expectSafe = (html: string) => {
    expect(html).toContain("River &lt;Drive&gt;");
    expect(html).toContain("Ann &lt;b&gt;Attendee&lt;/b&gt;");
    expect(html).not.toContain("<b>");
    expect(html).not.toContain("secret-123");
  };

  it.each([
    [
      "confirmation",
      () => renderEventJoinConfirmation("ann@example.com", attendee, event),
    ],
    [
      "organizer notice",
      () => renderEventJoinOrganizerNotice("host@example.com", event, attendee),
    ],
    ["cancellation", () => renderEventCancellations(ann, event)[0]],
    ["update", () => renderEventUpdates(ann, event, allChanges)[0]],
    [
      "decline",
      () => renderEventDecline("ann@example.com", attendee, event, false),
    ],
    [
      "request notice",
      () =>
        renderEventRequestOrganizerNotice(
          "host@example.com",
          event,
          attendee,
          "pending",
        ),
    ],
  ])("writes the %s escaped, without the meeting link", (_label, render) => {
    expectSafe(render().html);
  });

  it("writes one message per person, never a shared list", () => {
    const people = Array.from({ length: 3 }, (_, i) => ({
      email: `person${i}@example.com`,
      name: `Person ${i}`,
    }));

    const messages = renderEventCancellations(people, event);

    expect(messages.map((message) => message.to)).toEqual(
      people.map((person) => person.email),
    );
    expect(messages[1].html).toContain("Hi Person 1,");
    expect(messages[1].html).not.toContain("Person 2");
  });

  it("gives the organizer the running total and the attendee page", () => {
    const { to, html } = renderEventJoinOrganizerNotice(
      "host@example.com",
      event,
      "Ann",
    );

    expect(to).toBe("host@example.com");
    expect(html).toContain("4 of 10 places taken");
    expect(html).toContain("/organization/events/river-drive/attendees");
    expect(html).not.toContain("@example.com");
  });

  it("writes the organization setup reminder escaped, with the setup link", () => {
    const { to, subject, html } = renderOrganizationSetupReminder(
      "org@example.com",
      "Helping <Hands>",
    );

    expect(to).toBe("org@example.com");
    expect(subject).toContain("Finish your KarmaCircle organization");
    expect(html).toContain("Helping &lt;Hands&gt;");
    expect(html).toContain("/organization/setup");
  });

  it("tells an invited person which address to sign in with", () => {
    const { subject, html } = renderEventInvitation(
      "guest@example.com",
      event,
      "Helping & Hands",
    );

    expect(subject).toBe("You're invited to River <Drive>");
    expect(html).toContain("Helping &amp; Hands");
    expect(html).toContain("<strong>guest@example.com</strong>");
  });

  it("writes times in the event's own timezone when it has one", () => {
    const { html } = renderEventJoinConfirmation(
      "ann@example.com",
      "Ann",
      event,
    );

    expect(html).toContain("10:00");
    expect(html).toContain("GMT+5:30");
    expect(html).not.toContain("UTC</p>");
  });

  it.each([undefined, "Mars/Base"])(
    "writes UTC when the stored timezone is %s",
    (timezone) => {
      const { html } = renderEventJoinConfirmation("ann@example.com", "Ann", {
        ...event,
        timezone,
      });

      expect(html).toContain("4:30 AM UTC");
    },
  );

  it("says who cancelled and when it was, linking to the event", () => {
    const [{ to, subject, html }] = renderEventCancellations(ann, event);

    expect(to).toBe("ann@example.com");
    expect(subject).toBe("River <Drive> was cancelled");
    expect(html).toContain("Helping &amp; Hands");
    expect(html).toContain("10:00");
    expect(html).toContain("http://localhost:3000/events/river-drive");
  });

  it("lists every change in an update, escaped, linking to the event", () => {
    const [{ subject, html }] = renderEventUpdates(ann, event, allChanges);

    expect(subject).toBe("River <Drive> has changed");
    expect(html).toContain("New time: ");
    expect(html).toContain("10:00");
    expect(html).toContain("12:00");
    expect(html).toContain("the event is now both in person and online");
    expect(html).toContain(
      "New venue: 12 &lt;River&gt; Road, Guwahati, Assam, India",
    );
    expect(html).toContain("New meeting link");
    expect(html).toContain("/events/river-drive");
  });

  it("lists only what changed", () => {
    const [{ html }] = renderEventUpdates(ann, event, {
      time: false,
      mode: false,
      venue: false,
      meetingLink: true,
    });

    expect(html.match(/<li>/g)).toHaveLength(1);
    expect(html).toContain("New meeting link");
  });

  it("words a removal differently from a refused request", () => {
    const removed = renderEventDecline("ann@example.com", "Ann", event, true);
    expect(removed.subject).toBe("Your place at River <Drive> was removed");
    expect(removed.html).toContain("removed your place");

    const refused = renderEventDecline("ann@example.com", "Ann", event, false);
    expect(refused.subject).toBe(
      "Your request to join River <Drive> was not approved",
    );
    expect(refused.html).toContain("did not approve your request");
  });

  it("points the organizer to the attendee page for a waiting person", () => {
    const { subject, html } = renderEventRequestOrganizerNotice(
      "host@example.com",
      event,
      "Ann",
      "waitlisted",
    );

    expect(subject).toBe("Ann joined the waitlist for River <Drive>");
    expect(html).toContain("/organization/events/river-drive/attendees");
    expect(html).not.toContain("@example.com");
  });
});
