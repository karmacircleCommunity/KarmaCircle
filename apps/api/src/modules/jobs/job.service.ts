import { createHash } from "node:crypto";
import { DbExecutor } from "../../config/database";
import { env } from "../../config/env";
import { logger } from "../../config/logger";
import {
  DAILY_LIMITS,
  spendDailyBudget,
  spendDailyBudgets,
} from "../../middleware/budget";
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

const addressKey = (to: string) =>
  `mail-to:${createHash("sha256").update(to.trim().toLowerCase()).digest("hex")}`;

/**
 * The messages that fit today's caps: so many to one address, and so many in
 * all. What does not fit is dropped and logged, never queued for later.
 */
async function withinDailyCaps(
  tx: DbExecutor,
  messages: EmailMessage[],
): Promise<EmailMessage[]> {
  const perAddress = new Map<string, number>();
  for (const { to } of messages) {
    const key = addressKey(to);
    perAddress.set(key, (perAddress.get(key) ?? 0) + 1);
  }
  const open = await spendDailyBudgets(
    tx,
    perAddress,
    DAILY_LIMITS.emailsPerAddress,
  );
  let allowed = messages.filter(({ to }) => open.has(addressKey(to)));

  if (
    allowed.length > 0 &&
    !(await spendDailyBudget(
      tx,
      "mail-queued",
      DAILY_LIMITS.queuedEmails,
      allowed.length,
    ))
  ) {
    allowed = [];
  }

  if (allowed.length < messages.length) {
    logger.warn(
      { dropped: messages.length - allowed.length },
      "Daily email cap reached: some emails were not queued",
    );
  }
  return allowed;
}

/**
 * Queues emails for the worker, splitting a long list into several jobs. Pass
 * the transaction that makes the change the emails report, so both are saved or
 * neither is. Call `wakeWorker()` once that transaction has committed.
 * Resolves with how many messages were queued, which is fewer when a daily cap
 * is reached.
 */
export async function enqueueEmail(
  tx: DbExecutor,
  messages: EmailMessage[],
): Promise<number> {
  const allowed = await withinDailyCaps(tx, messages);
  const batches: (typeof jobs.$inferInsert)[] = [];
  for (let at = 0; at < allowed.length; at += EMAIL_JOB_MESSAGES_MAX) {
    batches.push({
      kind: "email",
      payload: { messages: allowed.slice(at, at + EMAIL_JOB_MESSAGES_MAX) },
    });
  }
  if (batches.length > 0) await tx.insert(jobs).values(batches);
  return allowed.length;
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
