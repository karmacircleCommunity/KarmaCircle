import { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { STATUS_CODE, STATUS_MESSAGE } from "../constants/http-status";
import { logger } from "../config/logger";
import { reportError } from "../config/sentry";
import { PG_ERROR, postgresErrorCode, toLoggableError } from "../db/errors";

export class AppError extends Error {
  readonly statusCode: number;
  readonly isOperational = true;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
    Error.captureStackTrace(this, this.constructor);
  }
}

export function notFoundHandler(_req: Request, res: Response) {
  res.status(STATUS_CODE.NOT_FOUND).json({ message: STATUS_MESSAGE.NOT_FOUND });
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({ message: err.message });
  }

  if (err instanceof ZodError) {
    return res.status(STATUS_CODE.BAD_REQUEST).json({
      message: "Validation failed",
      errors: err.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    });
  }

  if (postgresErrorCode(err) === PG_ERROR.UniqueViolation) {
    return res
      .status(STATUS_CODE.CONFLICT)
      .json({ message: "A record with these details already exists" });
  }

  // Text PostgreSQL cannot store (a NUL character) is the caller's mistake.
  const pgCode = postgresErrorCode(err);
  if (
    pgCode === PG_ERROR.InvalidByteSequence ||
    pgCode === PG_ERROR.UntranslatableCharacter
  ) {
    return res.status(STATUS_CODE.BAD_REQUEST).json({
      message: "Validation failed",
      errors: ["Text contains a character that cannot be saved"],
    });
  }

  // Errors raised by the body parsers (a payload over the limit, malformed JSON)
  // carry their own 4xx status. Answer with it instead of a 500.
  if (
    err &&
    typeof err === "object" &&
    "status" in err &&
    typeof (err as { status: unknown }).status === "number"
  ) {
    const { status, type } = err as { status: number; type?: string };
    if (status >= 400 && status < 500) {
      return res.status(status).json({
        message:
          status === 413
            ? "That upload is too large."
            : type === "entity.parse.failed"
              ? "The request body is not valid JSON."
              : "The request could not be read.",
      });
    }
  }

  logger.error({ err: toLoggableError(err) }, "Unhandled error");
  // Answer after the report is sent: a serverless function can be frozen as
  // soon as the response is written. Without SENTRY_DSN this resolves at once.
  void reportError(err).finally(() => {
    res
      .status(STATUS_CODE.INTERNAL_SERVER_ERROR)
      .json({ message: STATUS_MESSAGE.INTERNAL_SERVER_ERROR });
  });
  return undefined;
}
