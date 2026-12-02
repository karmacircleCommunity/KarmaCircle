import "dotenv/config";
import type { AddressInfo } from "node:net";
import { createApp } from "./app";
import { closeDatabase, connectToDatabase } from "./config/database";
import { env } from "./config/env";
import { logger } from "./config/logger";
import { initSentry } from "./config/sentry";

async function main() {
  initSentry();
  await connectToDatabase();

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    // The port the server opened, which is not always the one asked for.
    const { port } = server.address() as AddressInfo;
    logger.info(`API is running on port ${port}`);
  });

  const shutdown = (signal: string) => {
    logger.info(`${signal} received, shutting down gracefully`);
    server.close(() => {
      void closeDatabase().finally(() => process.exit(0));
    });
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch((error) => {
  logger.error({ err: error }, "Failed to start server");
  process.exit(1);
});
