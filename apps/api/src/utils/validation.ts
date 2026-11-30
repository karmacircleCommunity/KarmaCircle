import { z } from "zod";

/**
 * The wording of API validation errors, and the checks Zod's own methods define
 * differently from what the API promises.
 *
 * Clients show these messages to people, so they are fixed here instead of
 * following the library's defaults. A message written on a schema still wins.
 */
export const errorMessages: z.core.$ZodErrorMap = (issue) => {
  switch (issue.code) {
    case "invalid_type": {
      if (issue.input === undefined) return "Required";
      if (issue.expected === "date") return "Invalid date";
      const received = typeName(issue.input);
      // Only a number too large for JavaScript to hold is both.
      if (issue.expected === received) return "Number must be finite";
      return `Expected ${issue.expected}, received ${received}`;
    }
    case "invalid_value": {
      if (issue.input === undefined) return "Required";
      const options = issue.values.map((value) => `'${String(value)}'`);
      return typeof issue.input === "string"
        ? `Invalid enum value. Expected ${options.join(" | ")}, received '${issue.input}'`
        : `Expected ${options.join(" | ")}, received ${typeName(issue.input)}`;
    }
    case "too_small": {
      if (issue.origin === "array") {
        return `Array must contain at least ${issue.minimum} element(s)`;
      }
      const bound = issue.inclusive
        ? "greater than or equal to"
        : "greater than";
      return `Number must be ${bound} ${issue.minimum}`;
    }
    case "too_big": {
      if (issue.origin === "array") {
        return `Array must contain at most ${issue.maximum} element(s)`;
      }
      if (issue.origin === "string") {
        return `String must contain at most ${issue.maximum} character(s)`;
      }
      const bound = issue.inclusive ? "less than or equal to" : "less than";
      return `Number must be ${bound} ${issue.maximum}`;
    }
    case "invalid_format":
      return issue.format === "regex" ? "Invalid" : `Invalid ${issue.format}`;
    case "unrecognized_keys":
      return `Unrecognized key(s) in object: ${issue.keys
        .map((key) => `'${key}'`)
        .join(", ")}`;
    default:
      return "Invalid input";
  }
};

const typeName = (value: unknown) => {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (Number.isNaN(value)) return "nan";
  return typeof value;
};

/**
 * String length limits, for `.refine(...atMost(80))`. They count UTF-16 units,
 * like the browser's `maxLength`, so an emoji counts as two. Zod's `.min()` and
 * `.max()` count code points on strings; use those only on numbers and arrays.
 */
export const atLeast = (
  min: number,
  message = `String must contain at least ${min} character(s)`,
) => [(value: string) => value.length >= min, message] as const;

export const atMost = (
  max: number,
  message = `String must contain at most ${max} character(s)`,
) => [(value: string) => value.length <= max, message] as const;

/**
 * Wraps a limit on a field that is `.transform()`ed, as in
 * `.refine(...aborting(atMost(80)))`: a failure also holds back the object's
 * cross-field rules, which would otherwise judge the rejected value.
 */
export const aborting = <Value>([check, message]: readonly [
  (value: Value) => boolean,
  string,
]) => [check, { message, abort: true }] as const;

/**
 * Pass to an array's `.min()` or `.max()`. By default Zod also applies them to
 * anything with a `length`, so a long string sent for a list would get a second,
 * misleading error. Keep the limit on Zod's own `.max()`: it rejects an
 * oversized list without validating each item, which bounds memory use.
 */
const arrayCheck = {
  abort: false,
  // Read by Zod for every check, though `.max()`'s parameter type omits it.
  when: (payload: { value: unknown }) => Array.isArray(payload.value),
};
export const arraysOnly: Pick<typeof arrayCheck, "abort"> = arrayCheck;

/**
 * For `.refine(...wholeNumber())`. Unlike Zod's `.int()`, a failure here still
 * lets the range checks after it report, and large whole numbers are allowed.
 */
export const wholeNumber = (message = "Expected integer, received float") =>
  [(value: number) => Number.isInteger(value), message] as const;

/**
 * Any address the URL parser accepts, saved exactly as sent. Zod's `.url()`
 * rewrites the value by dropping tabs and line breaks.
 */
export const isUrl = [
  (value: string) => {
    try {
      new URL(value);
      return true;
    } catch {
      return false;
    }
  },
  "Invalid url",
] as const;
