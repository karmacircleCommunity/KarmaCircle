import { Resend } from "resend";
import { env } from "./env";
import { STATUS_CODE } from "../constants/http-status";
import { AppError } from "../middleware/error-handler";
import { logger } from "./logger";
import type { EmailMessage } from "../modules/jobs/job.service";
import type { IEvent } from "../modules/events/event.model";
import type { EventChanges } from "../modules/events/event.service";

const DEFAULT_FROM = "KarmaCircle <onboarding@resend.dev>";

/**
 * Every email the API writes. Only the password reset is sent from here, inside
 * the request, because the person is waiting for it and its link should not sit
 * in a table. Everything else is rendered here and queued for the worker
 * (modules/jobs/job.service.ts), which sends it.
 */

// Constructed lazily, not at module load — same reasoning as
// payment.service.ts's getRazorpayClient: RESEND_API_KEY is optional in
// env.ts, so building the client eagerly at import time would crash the
// whole API on boot rather than just the one route that actually needs it.
let resend: Resend | null = null;

function getResendClient(): Resend {
  if (!env.RESEND_API_KEY) {
    throw new AppError(
      STATUS_CODE.SERVICE_UNAVAILABLE,
      "Email sending is not configured yet.",
    );
  }

  if (!resend) {
    resend = new Resend(env.RESEND_API_KEY);
  }

  return resend;
}

/**
 * Non-production outbox. Password reset links are captured here in both
 * development and test so neither environment can reach Resend. The test
 * route and loopback-only development route expose links for local flows.
 */
interface ResetOutboxEntry {
  to: string;
  resetUrl: string;
}
const nonProductionOutbox: ResetOutboxEntry[] = [];

export function getLastResetUrl(to: string): string | undefined {
  return [...nonProductionOutbox].reverse().find((entry) => entry.to === to)
    ?.resetUrl;
}

export function clearResetOutbox(): void {
  nonProductionOutbox.length = 0;
}

function resetEmailHtml(resetUrl: string): string {
  return `
    <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto;">
      <h2>Reset your KarmaCircle password</h2>
      <p>We got a request to reset the password for this account. This link expires in 1 hour.</p>
      <p><a href="${resetUrl}" style="display:inline-block;padding:12px 20px;background:#a8623e;color:#fff;border-radius:8px;text-decoration:none;">Reset password</a></p>
      <p>If you didn't request this, you can safely ignore this email — your password won't change.</p>
    </div>
  `;
}

export async function sendPasswordResetEmail(
  to: string,
  resetUrl: string,
): Promise<void> {
  if (env.NODE_ENV !== "production") {
    nonProductionOutbox.push({ to, resetUrl });
    return;
  }

  const client = getResendClient();

  const { error } = await client.emails.send({
    from: env.RESEND_FROM_EMAIL || DEFAULT_FROM,
    to,
    subject: "Reset your KarmaCircle password",
    html: resetEmailHtml(resetUrl),
  });

  if (error) {
    logger.error({ error }, "Failed to send password reset email");
    throw new AppError(
      STATUS_CODE.INTERNAL_SERVER_ERROR,
      "Failed to send the password reset email, try again later.",
    );
  }
}

/**
 * Tells a brand-new organization its profile is still a draft (November 2026).
 * Organizations can host events straight away, so this is the nudge instead of
 * a gate: finish the details so the public page works and people can find it.
 */
export function renderOrganizationSetupReminder(
  to: string,
  organizationName: string,
): EmailMessage {
  const setupUrl = webUrl("/organization/setup");
  const safeName = escapeHtml(organizationName || "there");

  return {
    to,
    subject: "Finish your KarmaCircle organization details",
    html: `
      <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto; color: #282828;">
        <h2>Welcome to KarmaCircle</h2>
        <p>Hi ${safeName},</p>
        <p>You can host events right away. Your organization page is still a draft, though: until you add your details, people cannot open it, and some things may look incomplete.</p>
        <p><a href="${setupUrl}" style="display:inline-block;padding:12px 20px;background:#a8623e;color:#fff;border-radius:8px;text-decoration:none;">Add your details</a></p>
        <p>It takes a few minutes, and you can skip questions and come back.</p>
        <p>KarmaCircle</p>
      </div>
    `,
  };
}

/** Whether the runtime knows `zone`, so a bad stored value never breaks an email. */
function isUsableZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });
}

const webUrl = (path: string) => `${env.ORIGIN_URL.replace(/\/$/, "")}${path}`;
const eventPageUrl = (uid: string) =>
  webUrl(`/events/${encodeURIComponent(uid)}`);
const attendeesPageUrl = (uid: string) =>
  webUrl(`/organization/events/${encodeURIComponent(uid)}/attendees`);

/**
 * A moment of an event as its emails write it: in the event's own timezone when
 * it has one (PG-11), named in the text ("... 4:58 PM GMT+5:30"); otherwise in
 * UTC, labelled. Plain text, so escape it before it goes into HTML.
 */
function formatEventMoment(event: IEvent, moment: Date): string {
  const zone =
    event.timezone && isUsableZone(event.timezone) ? event.timezone : undefined;
  const date = new Intl.DateTimeFormat("en", {
    dateStyle: "full",
    timeStyle: zone ? "long" : "short",
    timeZone: zone ?? "UTC",
  }).format(new Date(moment));
  return zone ? date : `${date} UTC`;
}

export function renderEventJoinConfirmation(
  to: string,
  attendeeName: string,
  event: IEvent,
): EmailMessage {
  const eventUrl = eventPageUrl(event.uid);
  const date = formatEventMoment(event, event.startTime);
  const safeName = escapeHtml(attendeeName || "there");
  const safeEventName = escapeHtml(event.name);

  return {
    to,
    subject: `You're going to ${event.name}`,
    html: `
      <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto; color: #282828;">
        <h2>You're going!</h2>
        <p>Hi ${safeName},</p>
        <p>Your place at <strong>${safeEventName}</strong> is confirmed.</p>
        <p>${escapeHtml(date)}</p>
        <p><a href="${eventUrl}" style="display:inline-block;padding:12px 20px;background:#a8623e;color:#fff;border-radius:8px;text-decoration:none;">View event details</a></p>
        <p>See you there,<br />KarmaCircle</p>
      </div>
    `,
  };
}

/**
 * Tells an event's organizer that someone joined (PG-6). Carries the attendee's
 * name and the running total, never their email (the organizer sees that on
 * the attendee list).
 */
export function renderEventJoinOrganizerNotice(
  to: string,
  event: IEvent,
  attendeeName: string,
): EmailMessage {
  const listUrl = attendeesPageUrl(event.uid);
  const safeEventName = escapeHtml(event.name);
  const safeAttendee = escapeHtml(attendeeName || "Someone");
  const total = event.registrationCount;
  const spots = event.capacity
    ? ` (${total} of ${event.capacity} places taken)`
    : ` (${total} registered)`;

  return {
    to,
    subject: `${attendeeName || "Someone"} joined ${event.name}`,
    html: `
      <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto; color: #282828;">
        <h2>New registration</h2>
        <p><strong>${safeAttendee}</strong> joined <strong>${safeEventName}</strong>${escapeHtml(spots)}.</p>
        <p><a href="${listUrl}" style="display:inline-block;padding:12px 20px;background:#a8623e;color:#fff;border-radius:8px;text-decoration:none;">See who is coming</a></p>
        <p>KarmaCircle</p>
      </div>
    `,
  };
}

/**
 * Invites someone to an event (PG-4), with a link to its page. The invitee must
 * sign in with this exact address to use the invite, which the email says.
 */
export function renderEventInvitation(
  to: string,
  event: IEvent,
  organizerName: string,
): EmailMessage {
  const eventUrl = eventPageUrl(event.uid);
  const date = formatEventMoment(event, event.startTime);
  const safeEventName = escapeHtml(event.name);
  const safeOrganizer = escapeHtml(organizerName || "An organizer");
  const safeTo = escapeHtml(to);

  return {
    to,
    subject: `You're invited to ${event.name}`,
    html: `
      <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto; color: #282828;">
        <h2>You're invited</h2>
        <p><strong>${safeOrganizer}</strong> invited you to <strong>${safeEventName}</strong>.</p>
        <p>${escapeHtml(date)}</p>
        <p><a href="${eventUrl}" style="display:inline-block;padding:12px 20px;background:#a8623e;color:#fff;border-radius:8px;text-decoration:none;">View the event</a></p>
        <p>To join, sign in or sign up to KarmaCircle with <strong>${safeTo}</strong>, the address this invitation was sent to.</p>
        <p>KarmaCircle</p>
      </div>
    `,
  };
}

/** An email about a change to an event or a registration. */
interface EventNotice {
  to: string;
  subject: string;
  heading: string;
  /** HTML, so everything in it that came from a person must already be escaped. */
  body: string;
  button: { label: string; url: string };
}

/** A notice as an email: a heading, the paragraphs and one button. */
function eventNoticeMessage(notice: EventNotice): EmailMessage {
  return {
    to: notice.to,
    subject: notice.subject,
    html: `
      <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto; color: #282828;">
        <h2>${notice.heading}</h2>
        ${notice.body}
        <p><a href="${notice.button.url}" style="display:inline-block;padding:12px 20px;background:#a8623e;color:#fff;border-radius:8px;text-decoration:none;">${notice.button.label}</a></p>
        <p>KarmaCircle</p>
      </div>
    `,
  };
}

/** Someone a notice about an event goes to. */
export interface EventRecipient {
  email: string;
  name: string;
}

/**
 * Tells the people going, waiting for an answer or waitlisted that the event is
 * off. One message each, so nobody sees another address.
 */
export function renderEventCancellations(
  recipients: EventRecipient[],
  event: IEvent,
): EmailMessage[] {
  const date = formatEventMoment(event, event.startTime);

  return recipients.map(({ email, name }) =>
    eventNoticeMessage({
      to: email,
      subject: `${event.name} was cancelled`,
      heading: "Event cancelled",
      body: `
        <p>Hi ${escapeHtml(name || "there")},</p>
        <p><strong>${escapeHtml(event.hostName || "The organizer")}</strong> cancelled <strong>${escapeHtml(event.name)}</strong>.</p>
        <p>It was planned for ${escapeHtml(date)}.</p>`,
      button: { label: "View the event", url: eventPageUrl(event.uid) },
    }),
  );
}

const MODE_DESCRIPTIONS: Record<IEvent["mode"], string> = {
  Online: "online",
  Offline: "in person",
  Hybrid: "both in person and online",
};

/**
 * Tells the people going what changed about the time, the format, the venue or
 * the meeting link. The link itself is never written in the email, which can be
 * forwarded; the event page shows it to the people going.
 */
export function renderEventUpdates(
  recipients: EventRecipient[],
  event: IEvent,
  changes: EventChanges,
): EmailMessage[] {
  const lines: string[] = [];
  if (changes.time) {
    lines.push(
      `New time: ${formatEventMoment(event, event.startTime)} to ${formatEventMoment(event, event.endTime)}`,
    );
  }
  if (changes.mode) {
    lines.push(`New format: the event is now ${MODE_DESCRIPTIONS[event.mode]}`);
  }
  if (changes.venue) {
    const venue = [event.address, event.city, event.state, event.country]
      .filter(Boolean)
      .join(", ");
    lines.push(`New venue: ${venue}`);
  }
  if (changes.meetingLink) {
    lines.push("New meeting link: you can find it on the event page");
  }
  const list = lines.map((line) => `<li>${escapeHtml(line)}</li>`).join("");

  return recipients.map(({ email, name }) =>
    eventNoticeMessage({
      to: email,
      subject: `${event.name} has changed`,
      heading: "Event details changed",
      body: `
        <p>Hi ${escapeHtml(name || "there")},</p>
        <p><strong>${escapeHtml(event.name)}</strong>, which you are going to, was updated.</p>
        <ul>${list}</ul>`,
      button: { label: "View event details", url: eventPageUrl(event.uid) },
    }),
  );
}

/**
 * Tells a person the organizer did not approve their request, or, when they
 * `wasGoing`, took their place away.
 */
export function renderEventDecline(
  to: string,
  attendeeName: string,
  event: IEvent,
  wasGoing: boolean,
): EmailMessage {
  const safeEventName = `<strong>${escapeHtml(event.name)}</strong>`;

  return eventNoticeMessage({
    to,
    subject: wasGoing
      ? `Your place at ${event.name} was removed`
      : `Your request to join ${event.name} was not approved`,
    heading: wasGoing ? "Your place was removed" : "Request not approved",
    body: `
      <p>Hi ${escapeHtml(attendeeName || "there")},</p>
      <p>${
        wasGoing
          ? `The organizer removed your place at ${safeEventName}.`
          : `The organizer did not approve your request to join ${safeEventName}.`
      }</p>`,
    button: { label: "View the event", url: eventPageUrl(event.uid) },
  });
}

/**
 * Tells the organizer that someone asked to join or went on the waitlist, so a
 * decision is waiting on the attendee page. Carries the person's name, never
 * their email.
 */
export function renderEventRequestOrganizerNotice(
  to: string,
  event: IEvent,
  attendeeName: string,
  status: "pending" | "waitlisted",
): EmailMessage {
  const name = attendeeName || "Someone";
  const action =
    status === "waitlisted" ? "joined the waitlist for" : "asked to join";

  return eventNoticeMessage({
    to,
    subject: `${name} ${action} ${event.name}`,
    heading:
      status === "waitlisted" ? "New on the waitlist" : "New request to join",
    body: `
      <p><strong>${escapeHtml(name)}</strong> ${action} <strong>${escapeHtml(event.name)}</strong>.</p>`,
    button: { label: "Review the list", url: attendeesPageUrl(event.uid) },
  });
}
