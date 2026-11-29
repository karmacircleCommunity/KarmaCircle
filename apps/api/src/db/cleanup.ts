import { logger } from "../config/logger";
import { toLoggableError } from "./errors";

/**
 * PostgreSQL has no time-to-live index, so expired rows are deleted by the code
 * that writes them. The returned function runs `purge` at most once per
 * `intervalMs` on each server instance, and never fails the caller.
 */
export function createPeriodicPurge(
  intervalMs: number,
  purge: () => Promise<unknown>,
): () => Promise<void> {
  let nextRunAt = 0;

  return async () => {
    if (Date.now() < nextRunAt) return;
    nextRunAt = Date.now() + intervalMs;
    try {
      await purge();
    } catch (error) {
      logger.warn(
        { err: toLoggableError(error) },
        "Could not delete expired rows",
      );
    }
  };
}
