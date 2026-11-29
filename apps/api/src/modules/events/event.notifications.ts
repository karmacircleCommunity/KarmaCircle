import { SQL, and, eq, ne } from "drizzle-orm";
import { DbExecutor, db } from "../../config/database";
import {
  EventRecipient,
  renderEventCancellations,
  renderEventDecline,
  renderEventInvitation,
  renderEventJoinConfirmation,
  renderEventJoinOrganizerNotice,
  renderEventRequestOrganizerNotice,
  renderEventUpdates,
} from "../../config/mailer";
import { EmailMessage, enqueueEmail, wakeWorker } from "../jobs/job.service";
import { findByHandle } from "../organizations/organization.service";
import { IEvent, eventRegistrations } from "./event.model";
import type { EventChanges } from "./event.service";
import type { RegistrationStatus } from "./event.constants";

interface Person {
  email: string;
  name: string;
}

/**
 * Every email that follows a change to an event or a registration, as plain
 * data: what happened, to which event (as it was at that moment), and to whom.
 */
export type EventEmail = { event: IEvent } & (
  | { kind: "join-confirmation"; attendee: Person }
  | { kind: "organizer-joined"; attendeeName: string }
  | {
      kind: "organizer-request";
      attendeeName: string;
      status: "pending" | "waitlisted";
    }
  | { kind: "invitation"; to: string }
  | { kind: "cancelled" }
  | { kind: "changed"; changes: EventChanges }
  | {
      kind: "declined";
      attendee: Person;
      previousStatus: RegistrationStatus;
    }
);

/** The registrations of an event that `condition` matches, as recipients. */
async function findRecipients(
  tx: DbExecutor,
  uid: string,
  condition: SQL,
): Promise<EventRecipient[]> {
  return tx
    .select({
      email: eventRegistrations.attendeeEmail,
      name: eventRegistrations.attendeeName,
    })
    .from(eventRegistrations)
    .where(and(eq(eventRegistrations.eventUid, uid), condition));
}

/** Where to send the organizer a notice about their event (PG-6). */
async function findOrganizerEmail(tx: DbExecutor, event: IEvent) {
  const organization = await findByHandle(event.organizerHandle, tx);
  return organization?.ownerEmail ?? null;
}

/** The messages one `EventEmail` becomes. */
async function render(
  tx: DbExecutor,
  email: EventEmail,
): Promise<EmailMessage[]> {
  const { event } = email;

  switch (email.kind) {
    case "join-confirmation":
      return [
        renderEventJoinConfirmation(
          email.attendee.email,
          email.attendee.name,
          event,
        ),
      ];
    case "organizer-joined": {
      const to = await findOrganizerEmail(tx, event);
      return to
        ? [renderEventJoinOrganizerNotice(to, event, email.attendeeName)]
        : [];
    }
    case "organizer-request": {
      const to = await findOrganizerEmail(tx, event);
      return to
        ? [
            renderEventRequestOrganizerNotice(
              to,
              event,
              email.attendeeName,
              email.status,
            ),
          ]
        : [];
    }
    case "invitation":
      return [renderEventInvitation(email.to, event, event.hostName)];
    // Everyone going, waiting for an answer or waitlisted.
    case "cancelled":
      return renderEventCancellations(
        await findRecipients(
          tx,
          event.uid,
          ne(eventRegistrations.status, "declined"),
        ),
        event,
      );
    // The people going.
    case "changed":
      return renderEventUpdates(
        await findRecipients(
          tx,
          event.uid,
          eq(eventRegistrations.status, "going"),
        ),
        event,
        email.changes,
      );
    case "declined":
      return [
        renderEventDecline(
          email.attendee.email,
          email.attendee.name,
          event,
          email.previousStatus === "going",
        ),
      ];
  }
}

export type QueueEventEmail = (email: EventEmail) => Promise<void>;

/**
 * The one way a change that people hear about is made: `work` runs in a
 * transaction, and every email it queues is saved with the change or not at all
 * (a transactional outbox). The worker is woken after the commit.
 */
export async function transactionWithEmails<T>(
  work: (tx: DbExecutor, queueEmail: QueueEventEmail) => Promise<T>,
): Promise<T> {
  let queued = 0;
  const result = await db.transaction((tx) =>
    work(tx, async (email) => {
      queued += await enqueueEmail(tx, await render(tx, email));
    }),
  );
  if (queued > 0) await wakeWorker();
  return result;
}
