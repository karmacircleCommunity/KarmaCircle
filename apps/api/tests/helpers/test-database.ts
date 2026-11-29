import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client, Pool } from "pg";

/**
 * Creates the test database if it is missing and brings it up to date. The test
 * suites empty every table, so this refuses anything but a local database whose
 * name says it is disposable.
 */
export async function prepareTestDatabase(databaseUrl: string): Promise<void> {
  const url = new URL(databaseUrl);
  const name = url.pathname.slice(1);
  if (
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
    !/_(test|e2e)$/.test(name)
  ) {
    throw new Error(
      `Refusing to use '${name}' on '${url.hostname}' for tests: it must be a local database ending in _test or _e2e.`,
    );
  }

  const server = new URL(databaseUrl);
  server.pathname = "/postgres";
  const client = new Client({ connectionString: server.toString() });
  await client.connect();
  try {
    const found = await client.query(
      "select 1 from pg_database where datname = $1",
      [name],
    );
    if (found.rowCount === 0) {
      await client.query(`create database ${client.escapeIdentifier(name)}`);
    }
  } finally {
    await client.end();
  }

  const pool = new Pool({ connectionString: databaseUrl });
  try {
    await migrate(drizzle(pool), {
      migrationsFolder: path.resolve(__dirname, "../../migrations"),
    });
  } finally {
    await pool.end();
  }
}
