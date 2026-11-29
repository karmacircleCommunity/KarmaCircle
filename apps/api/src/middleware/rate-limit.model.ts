import { index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * One row per client key for the shared sign-in rate limit. A row is dead once
 * `reset_at` passes, and the store deletes dead rows (postgres-rate-limit-store.ts).
 */
export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").primaryKey(),
    count: integer("count").notNull(),
    resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("rate_limits_reset_at_idx").on(table.resetAt)],
);
