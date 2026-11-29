import { DrizzleQueryError } from "drizzle-orm";

/** The PostgreSQL error codes (SQLSTATE) this API answers specifically. */
export const PG_ERROR = {
  UniqueViolation: "23505",
  /** A NUL byte in a text value. */
  InvalidByteSequence: "22021",
  /** A NUL escape inside a jsonb value. */
  UntranslatableCharacter: "22P05",
} as const;

interface DriverError {
  code?: string;
  message?: string;
  table?: string;
  constraint?: string;
}

/** The driver's own error, which Drizzle wraps as the `cause` of its error. */
function driverError(error: unknown): unknown {
  return error instanceof DrizzleQueryError ? error.cause : error;
}

export function postgresErrorCode(error: unknown): string | undefined {
  const code = (driverError(error) as DriverError | undefined)?.code;
  return typeof code === "string" ? code : undefined;
}

/**
 * What is safe to log about a failed request. A Drizzle error carries the query
 * parameters, and a driver error can quote a whole row, so either could write a
 * password hash or an email address to the logs. Keep the query text and the
 * driver's short fields only.
 */
export function toLoggableError(error: unknown): unknown {
  if (!(error instanceof DrizzleQueryError)) return error;
  const cause = error.cause as DriverError | undefined;
  return {
    type: "DrizzleQueryError",
    query: error.query,
    code: cause?.code,
    message: cause?.message,
    table: cause?.table,
    constraint: cause?.constraint,
    stack: error.stack?.split("\n").filter((line) => /^\s+at /.test(line)),
  };
}
