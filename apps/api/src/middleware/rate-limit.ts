import type { Request } from "express";
import rateLimit from "express-rate-limit";
import { env } from "../config/env";
import { STATUS_CODE } from "../constants/http-status";
import type { AuthenticatedRequest } from "./auth";
import { PostgresRateLimitStore } from "./postgres-rate-limit-store";

/**
 * Real rate limiting only makes sense against real traffic. Skipping it in
 * NODE_ENV=test keeps the two Express-level limiters below from tripping
 * during a single Jest run — a test file that exercises `/auth/*` more than
 * `authLimiter`'s 20-per-15-minutes across its whole suite would otherwise
 * start getting real 429s partway through, unrelated to whatever behavior
 * that test is actually verifying.
 */
const skipInTest = () => env.NODE_ENV === "test";

export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTest,
  message: { message: "Too many requests, please try again later." },
});

// Sign-in, sign-up and password reset count in PostgreSQL so every server shares
// one count (S-2). The general limiter above stays in memory: it is a loose
// cap, and a database write on every request is not worth it. If the database
// cannot be reached, requests pass rather than fail.
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  store: new PostgresRateLimitStore(),
  passOnStoreError: true,
  standardHeaders: true,
  legacyHeaders: false,
  statusCode: STATUS_CODE.TOO_MANY_REQUESTS,
  skip: skipInTest,
  message: { message: "Too many auth attempts, please try again later." },
});

/**
 * A tighter limit for one route that is cheap to call and costly to serve,
 * counted in PostgreSQL like `authLimiter`. Counted per client address, or per
 * signed-in account with `perAccount` (use that one after `requireAuth`).
 */
function routeLimiter(
  name: string,
  limit: number,
  windowMs: number,
  perAccount = false,
) {
  return rateLimit({
    windowMs,
    limit,
    store: new PostgresRateLimitStore(`${name}:`),
    passOnStoreError: true,
    standardHeaders: true,
    legacyHeaders: false,
    statusCode: STATUS_CODE.TOO_MANY_REQUESTS,
    skip: skipInTest,
    ...(perAccount && {
      keyGenerator: (req: Request) => (req as AuthenticatedRequest).auth.email,
    }),
    message: { message: "Too many requests, please try again later." },
  });
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export const signupLimiter = routeLimiter("signup", 10, HOUR_MS);
export const passwordResetLimiter = routeLimiter("password-reset", 5, HOUR_MS);
export const reportLimiter = routeLimiter("report", 5, HOUR_MS);
export const orderLimiter = routeLimiter("order", 10, HOUR_MS / 4);
export const profileViewLimiter = routeLimiter("profile-view", 60, HOUR_MS / 4);
export const eventCreateLimiter = routeLimiter(
  "event-create",
  20,
  DAY_MS,
  true,
);
export const coverUploadLimiter = routeLimiter(
  "cover-upload",
  20,
  DAY_MS,
  true,
);
