import { DbExecutor } from "../../config/database";
import { env } from "../../config/env";
import { logger } from "../../config/logger";
import { jobs } from "./job.model";

/** One rendered email. The worker adds the sender. */
export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
}

/** Most messages one `email` job carries: what Resend accepts in one batch. */
export const EMAIL_JOB_MESSAGES_MAX = 100;

const WAKE_TIMEOUT_MS = 1500;

/**
 * Queues emails for the worker, splitting a long list into several jobs. Pass
 * the transaction that makes the change the emails report, so both are saved or
 * neither is. Call `wakeWorker()` once that transaction has committed.
 * Resolves with how many messages were queued.
 */
export async function enqueueEmail(
  tx: DbExecutor,
  messages: EmailMessage[],
): Promise<number> {
  const batches: (typeof jobs.$inferInsert)[] = [];
  for (let at = 0; at < messages.length; at += EMAIL_JOB_MESSAGES_MAX) {
    batches.push({
      kind: "email",
      payload: { messages: messages.slice(at, at + EMAIL_JOB_MESSAGES_MAX) },
    });
  }
  if (batches.length > 0) await tx.insert(jobs).values(batches);
  return messages.length;
}

/**
 * Tells the worker there is something to do. A courtesy only: the job is
 * already saved, and the worker also looks when it starts and on a schedule, so
 * a missing or slow worker never fails or holds up a request for long.
 */
export async function wakeWorker(): Promise<void> {
  if (!env.WORKER_URL) return;

  try {
    await fetch(`${env.WORKER_URL.replace(/\/+$/, "")}/wake`, {
      method: "POST",
      headers: env.WORKER_WAKE_SECRET
        ? { Authorization: `Bearer ${env.WORKER_WAKE_SECRET}` }
        : {},
      signal: AbortSignal.timeout(WAKE_TIMEOUT_MS),
    });
  } catch (error) {
    logger.debug({ err: error }, "The worker did not answer the wake call");
  }
}
