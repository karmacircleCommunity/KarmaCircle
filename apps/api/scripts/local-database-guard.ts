/**
 * The seeders write accounts with a published demo password. Refuse any
 * database that is not on this computer unless the caller says so out loud.
 */
export function assertLocalDatabase(databaseUrl: string): void {
  if (process.argv.includes("--allow-remote")) return;

  const { hostname } = new URL(databaseUrl);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(hostname)) {
    throw new Error(
      `Refusing to seed the database on '${hostname}'. Pass --allow-remote if that is intended.`,
    );
  }
}
