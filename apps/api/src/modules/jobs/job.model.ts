import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export const JOB_KINDS = ["email", "analytics_rollup"] as const;
export type JobKind = (typeof JOB_KINDS)[number];

export const JOB_STATUSES = ["queued", "done", "dead"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/**
 * The queue between this API and the Go worker (`apps/worker`). This file owns
 * the table; the contract is in docs/specs/jobs.md and docs/specs/worker.md.
 * The API only ever inserts `email` rows. The worker does everything else.
 */
export const jobs = pgTable(
  "jobs",
  {
    id: bigint("id", { mode: "number" })
      .primaryKey()
      .generatedAlwaysAsIdentity(),
    kind: text("kind", { enum: JOB_KINDS }).notNull(),
    payload: jsonb("payload").notNull().default({}),
    status: text("status", { enum: JOB_STATUSES }).notNull().default("queued"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    /** When the job is due. */
    runAt: timestamp("run_at", { withTimezone: true }).notNull().defaultNow(),
    lastError: text("last_error"),
    dedupeKey: text("dedupe_key").unique(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => [
    index("jobs_due_idx")
      .on(table.runAt, table.id)
      .where(sql`${table.status} = 'queued'`),
    check(
      "jobs_kind_check",
      sql`${table.kind} in ('email', 'analytics_rollup')`,
    ),
    check(
      "jobs_status_check",
      sql`${table.status} in ('queued', 'done', 'dead')`,
    ),
  ],
);
