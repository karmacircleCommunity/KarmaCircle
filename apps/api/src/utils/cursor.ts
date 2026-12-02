import { z } from "zod";

const MAX_CURSOR_LENGTH = 400;

/**
 * A cursor is the sort keys of the last row a client received, as an opaque
 * string. The next page starts after those keys, so it costs the same however
 * deep it is, and rows added or removed earlier in the list do not shift it.
 */
export const encodeCursor = (keys: string) =>
  Buffer.from(keys, "utf8").toString("base64url");

/** A `?cursor=` query value, decoded and checked against the expected keys. */
export const cursorParam = <Keys extends z.ZodTypeAny>(keys: Keys) =>
  z
    .string()
    .max(MAX_CURSOR_LENGTH)
    .transform((value, ctx): unknown => {
      try {
        return JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
      } catch {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Invalid cursor",
        });
        return z.NEVER;
      }
    })
    .pipe(keys);

/** A moment as PostgreSQL writes it in JSON, microseconds and offset kept. */
export const cursorMoment = z.string().datetime({ offset: true });
