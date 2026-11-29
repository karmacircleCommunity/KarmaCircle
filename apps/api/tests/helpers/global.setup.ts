import "./env.setup";
import { prepareTestDatabase } from "./test-database";

/** Creates and migrates the test database once, before any test file runs. */
export default async function globalSetup(): Promise<void> {
  await prepareTestDatabase(process.env.DATABASE_URL as string);
}
