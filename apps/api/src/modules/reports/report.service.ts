import { and, eq, gte } from "drizzle-orm";
import { db } from "../../config/database";
import { problemReports } from "./report.model";
import { CreateReportInput } from "./report.validation";

const COOLDOWN_MS = 2 * 60 * 60 * 1000;

export async function hasReportedRecently(email: string): Promise<boolean> {
  const cutoff = new Date(Date.now() - COOLDOWN_MS);
  const [recent] = await db
    .select({ id: problemReports.id })
    .from(problemReports)
    .where(
      and(
        eq(problemReports.email, email),
        gte(problemReports.createdAt, cutoff),
      ),
    )
    .limit(1);

  return recent !== undefined;
}

export async function createReport(data: CreateReportInput): Promise<void> {
  await db.insert(problemReports).values(data);
}
