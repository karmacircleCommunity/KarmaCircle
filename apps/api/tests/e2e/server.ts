/**
 * A real, listening instance of the API for Playwright's UI E2E suite
 * (apps/web/playwright.config.ts) to drive apps/web against.
 *
 * Not used by Jest — Jest drives the same createApp() in-process via
 * Supertest with nothing actually listening (see ../helpers/test-app.ts).
 * This script exists because a real browser driven by Playwright makes
 * real HTTP requests to VITE_API_URL and needs something actually bound to
 * that port.
 *
 * Backed by its own PostgreSQL database (`karmacircle_e2e`, or
 * `E2E_DATABASE_URL`), created and migrated on start, so a Playwright run never
 * touches development data. It needs a local PostgreSQL server running. This
 * process stays up for the whole Playwright run; the tables are emptied when it
 * starts and again by POSTing /__test__/reset (see ../../src/app.ts), which
 * apps/web's Playwright global setup calls.
 *
 * Started by `pnpm --filter karmacircle-api run test:e2e-server`, or
 * automatically by Playwright's own `webServer` config — see
 * docs/specs/testing.md (apps/web) for the full picture.
 */
import "./env.setup";
import express from "express";
import { createApp } from "../../src/app";
import { closeDatabase } from "../../src/config/database";
import { env } from "../../src/config/env";
import { resetDatabase } from "../../src/db/reset";
import { prepareTestDatabase } from "../helpers/test-database";
import { createE2eTestRouter } from "./test-routes";

async function main() {
  await prepareTestDatabase(env.DATABASE_URL);
  await resetDatabase();

  // Test-only helpers (see ./test-routes.ts) sit in front of the real app
  // and are not part of `createApp()`.
  const app = express();
  app.use(createE2eTestRouter());
  app.use(createApp());
  const port = Number(process.env.PORT);

  const server = app.listen(port, () => {
    // eslint-disable-next-line no-console -- a standalone script, not a request handler; nothing else logs startup here
    console.log(`[e2e] API listening on ${port}, backed by PostgreSQL`);
  });

  const shutdown = async (signal: string) => {
    // eslint-disable-next-line no-console -- see above
    console.log(`[e2e] ${signal} received, shutting down`);
    server.close();
    await closeDatabase();
    process.exit(0);
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((error) => {
  // eslint-disable-next-line no-console -- see above
  console.error("[e2e] Failed to start API test server", error);
  process.exit(1);
});
