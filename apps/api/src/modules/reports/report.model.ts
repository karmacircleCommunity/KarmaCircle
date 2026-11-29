import { index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

/** "Report a problem" submissions. */
export const problemReports = pgTable(
  "problem_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    email: text("email").notNull(),
    reportmessage: text("report_message").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  // Backs the cooldown lookup (report.service.ts).
  (table) => [
    index("problem_reports_email_created_at_idx").on(
      table.email,
      table.createdAt,
    ),
  ],
);
