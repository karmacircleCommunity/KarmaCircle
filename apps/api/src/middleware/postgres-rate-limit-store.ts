import { and, eq, gt, lte, sql } from "drizzle-orm";
import type { ClientRateLimitInfo, Options, Store } from "express-rate-limit";
import { db } from "../config/database";
import { createPeriodicPurge } from "../db/cleanup";
import { rateLimits } from "./rate-limit.model";

/**
 * Keeps `express-rate-limit` counts in PostgreSQL instead of in each server's
 * memory (S-2). On Vercel many instances run at once and each used to start
 * from zero, so the sign-in limit was easy to get around. The database is
 * already there, so this adds no new service.
 *
 * One row per key. Each hit is a single atomic upsert that either adds one or
 * starts a new window. Rows whose window has ended are deleted now and then.
 */
export class PostgresRateLimitStore implements Store {
  private windowMs = 0;
  private purgeExpired: () => Promise<void> = async () => undefined;

  /**
   * `prefix` keeps one limiter's counts apart from another's. The name is the
   * one `express-rate-limit` reads, so two limiters on one request are not
   * reported as one request counted twice.
   */
  constructor(readonly prefix = "") {}

  init(options: Options): void {
    this.windowMs = options.windowMs;
    this.purgeExpired = createPeriodicPurge(this.windowMs, () =>
      db.delete(rateLimits).where(lte(rateLimits.resetAt, new Date())),
    );
  }

  async increment(key: string): Promise<ClientRateLimitInfo> {
    await this.purgeExpired();

    const now = new Date();
    const next = new Date(now.getTime() + this.windowMs);
    const live = gt(rateLimits.resetAt, now);

    const [row] = await db
      .insert(rateLimits)
      .values({ key: this.prefix + key, count: 1, resetAt: next })
      .onConflictDoUpdate({
        target: rateLimits.key,
        set: {
          count: sql`case when ${live} then ${rateLimits.count} + 1 else 1 end`,
          resetAt: sql`case when ${live} then ${rateLimits.resetAt} else excluded.reset_at end`,
        },
      })
      .returning();

    return { totalHits: row.count, resetTime: row.resetAt };
  }

  async decrement(key: string): Promise<void> {
    await db
      .update(rateLimits)
      .set({ count: sql`${rateLimits.count} - 1` })
      .where(
        and(eq(rateLimits.key, this.prefix + key), gt(rateLimits.count, 0)),
      );
  }

  async resetKey(key: string): Promise<void> {
    await db.delete(rateLimits).where(eq(rateLimits.key, this.prefix + key));
  }
}
