import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { withVerifiedSsl } from "./connection-string";
import { env } from "./env";
import { logger } from "./logger";

/**
 * A deliberately small pool. Many serverless instances can run at once, each
 * with its own, so a deployment should use the provider's pooled connection
 * string (Neon's `-pooler` host). Idle connections are closed quickly so a
 * frozen instance does not hold them, and the connect timeout leaves room for a
 * database that has scaled to zero to wake up.
 */
export const pool = new Pool({
  connectionString: withVerifiedSsl(env.DATABASE_URL),
  max: 5,
  idleTimeoutMillis: 10_000,
  connectionTimeoutMillis: 15_000,
});

// An idle connection the server closes raises this on the pool. Unhandled, it
// would crash the process; the pool replaces the connection by itself.
pool.on("error", (error) => {
  logger.warn({ err: error }, "Idle PostgreSQL connection dropped");
});

export const db = drizzle(pool);

/** The database itself, or an open transaction on it. */
export type DbExecutor =
  typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Asks the database, every time. Read by `GET /health`. */
export async function isDatabaseConnected(): Promise<boolean> {
  try {
    await pool.query("select 1");
    return true;
  } catch {
    return false;
  }
}

export async function connectToDatabase(): Promise<void> {
  try {
    await pool.query("select 1");
    logger.info("Connected to PostgreSQL");
  } catch (error) {
    logger.error({ err: error }, "Error connecting to PostgreSQL");
    throw error;
  }
}

export async function closeDatabase(): Promise<void> {
  await pool.end();
}

/**
 * Connects at most once at a time, and retries after a failure.
 *
 * The serverless handler (`api/index.ts`) keeps one gate per instance. Holding
 * on to a rejected attempt would make every later request on that instance fail
 * until it restarts, so a failed attempt is forgotten and the next request tries
 * again. Requests that arrive during an attempt share it.
 */
export function createConnectionGate(
  connect: () => Promise<void> = connectToDatabase,
): () => Promise<void> {
  let attempt: Promise<void> | null = null;

  return () => {
    if (!attempt) {
      attempt = connect().catch((error: unknown) => {
        attempt = null;
        throw error;
      });
    }
    return attempt;
  };
}
