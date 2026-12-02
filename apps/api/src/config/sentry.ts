import * as Sentry from "@sentry/node";
import { env } from "./env";

/**
 * Error reporting. Off unless SENTRY_DSN is set, so development and test never
 * report. Only unexpected errors (the 500s in error-handler.ts, plus crashes)
 * reach Sentry; expected failures such as a 404 or a validation error do not.
 * No tracing and no personal data: request bodies, cookies and IP addresses are
 * not sent.
 */
export function initSentry() {
  if (!env.SENTRY_DSN || Sentry.isInitialized()) return;
  Sentry.init({
    dsn: env.SENTRY_DSN,
    environment: env.SENTRY_ENVIRONMENT ?? env.NODE_ENV,
    tracesSampleRate: 0,
    // Nothing about the person or the request: no user fields, cookies,
    // headers, query strings or bodies.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    },
  });
}

/**
 * Reports an unexpected error and waits briefly for it to be sent, because a
 * serverless function can be frozen as soon as the response is written.
 */
export async function reportError(err: unknown) {
  if (!Sentry.isInitialized()) return;
  try {
    Sentry.captureException(err);
    await Sentry.flush(2000);
  } catch {
    // Reporting must never change the answer the caller gets.
  }
}
