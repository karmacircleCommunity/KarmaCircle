import { getTableName, sql } from "drizzle-orm";
import { db } from "../config/database";
import { env } from "../config/env";
import * as schema from "./schema";

/** Empties every table. Test servers only (`POST /__test__/reset`). */
export async function resetDatabase(): Promise<void> {
  if (env.NODE_ENV !== "test") {
    throw new Error("resetDatabase() runs only when NODE_ENV is test");
  }
  const tables = [
    schema.users,
    schema.organizations,
    schema.organizationFollows,
    schema.organizationAnalyticsEvents,
    schema.events,
    schema.eventRegistrations,
    schema.eventInvites,
    schema.organizationViewDaily,
    schema.jobs,
    schema.paymentOrders,
    schema.products,
    schema.problemReports,
    schema.rateLimits,
  ].map((table) => sql.identifier(getTableName(table)));

  await db.execute(sql`truncate table ${sql.join(tables, sql`, `)} cascade`);
}
