import { sql } from "drizzle-orm";
import { DbExecutor, db } from "../config/database";
import { env } from "../config/env";
import { createPeriodicPurge } from "../db/cleanup";
import { rateLimits } from "./rate-limit.model";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Daily caps on the things that cost money or reach a stranger: email, mostly.
 * A request limit counts calls from one address; a budget counts what is spent,
 * whoever asks. Rows share the `rate_limits` table with the request limiters,
 * under their own `budget:` keys.
 */
export const DAILY_LIMITS = {
  /** All emails the API queues. */
  queuedEmails: 500,
  /** Queued emails to any one address. */
  emailsPerAddress: 20,
  /** Invitations one account may send, and all accounts together. */
  invitationsPerAccount: 50,
  invitations: 60,
  /** Reminders to new organizations. Anyone can sign up with any address. */
  setupReminders: 20,
  /** Password reset emails. These are sent by the API, not the worker. */
  passwordResets: 20,
  /** Anonymous profile views stored. */
  profileViews: 5000,
} as const;

const purgeExpired = createPeriodicPurge(DAY_MS, () =>
  db.delete(rateLimits).where(sql`${rateLimits.resetAt} <= now()`),
);

/**
 * Adds `amount` to each key's count for the current 24 hours and resolves with
 * the keys that are still within `limit`. Pass the open transaction, so what a
 * rolled back change spent is given back. Not enforced in tests, like the
 * request limiters.
 */
export async function spendDailyBudgets(
  executor: DbExecutor,
  spends: ReadonlyMap<string, number>,
  limit: number,
): Promise<Set<string>> {
  if (env.NODE_ENV === "test" || spends.size === 0) {
    return new Set(spends.keys());
  }
  await purgeExpired();

  const resetAt = new Date(Date.now() + DAY_MS);
  const live = sql`${rateLimits.resetAt} > now()`;
  const rows = await executor
    .insert(rateLimits)
    .values(
      // Always in the same order, so two requests cannot deadlock.
      [...spends]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, count]) => ({ key: `budget:${key}`, count, resetAt })),
    )
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${live} then ${rateLimits.count} + excluded.count else excluded.count end`,
        resetAt: sql`case when ${live} then ${rateLimits.resetAt} else excluded.reset_at end`,
      },
    })
    .returning();

  return new Set(
    rows
      .filter((row) => row.count <= limit)
      .map((row) => row.key.slice("budget:".length)),
  );
}

/** One key's version of `spendDailyBudgets`. */
export async function spendDailyBudget(
  executor: DbExecutor,
  key: string,
  limit: number,
  amount = 1,
): Promise<boolean> {
  const allowed = await spendDailyBudgets(
    executor,
    new Map([[key, amount]]),
    limit,
  );
  return allowed.has(key);
}
