import "dotenv/config";
import { defineConfig } from "drizzle-kit";
import { withVerifiedSsl } from "./src/config/connection-string";

// `db:generate` only reads the schema, so it works without DATABASE_URL.
// `db:migrate` connects, and drizzle-kit reports a missing URL itself.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./migrations",
  dbCredentials: { url: withVerifiedSsl(process.env.DATABASE_URL ?? "") },
  strict: true,
});
