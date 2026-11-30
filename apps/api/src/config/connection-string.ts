/**
 * Asks for full certificate verification by name.
 *
 * `pg` already treats `sslmode=prefer`, `require` and `verify-ca` as
 * `verify-full`, and warns on every start that its next major version will
 * follow libpq instead, which checks less. Naming `verify-full` keeps today's
 * behaviour through that upgrade, whatever a deployment's connection string
 * says. A string that opts into libpq's meaning (`uselibpqcompat=true`) is
 * left as written.
 */
export function withVerifiedSsl(connectionString: string): string {
  if (/[?&]uselibpqcompat=true(?=&|$)/.test(connectionString)) {
    return connectionString;
  }
  return connectionString.replace(
    /([?&]sslmode=)(?:prefer|require|verify-ca)(?=&|$)/g,
    "$1verify-full",
  );
}
