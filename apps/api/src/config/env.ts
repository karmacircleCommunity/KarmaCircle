import { z } from "zod";
import { errorMessages } from "../utils/validation";

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),
  PORT: z.coerce.number().default(5000),

  // PostgreSQL: accounts, organizations and the sign-in rate limit. In a
  // deployment, the provider's pooled connection string.
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),

  // The background worker (apps/worker) that sends queued emails. Both are
  // optional: without WORKER_URL nothing wakes it, and it still finds its jobs
  // when it starts or is called on a schedule. See modules/jobs/job.service.ts.
  WORKER_URL: z.string().optional(),
  WORKER_WAKE_SECRET: z.string().optional(),

  JWT_SECRET: z.string().min(1, "JWT_SECRET is required"),
  SECRET_KEY: z.string().min(1, "SECRET_KEY is required"),

  CLIENT_ID: z.string().min(1, "CLIENT_ID is required"),
  CLIENT_SECRET: z.string().min(1, "CLIENT_SECRET is required"),
  CALLBACK_URL: z.string().min(1, "CALLBACK_URL is required"),
  successURL: z.string().min(1, "successURL is required"),

  // Optional, not required, on purpose: Razorpay isn't wired up as a
  // launch-blocking dependency. payment.service.ts constructs the Razorpay
  // client lazily and throws a clear AppError if a request actually reaches
  // it without these set, rather than the whole API refusing to boot.
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),

  // Optional because Resend is used only in production. Development and
  // test capture password-reset links locally and never construct a client.
  RESEND_API_KEY: z.string().optional(),
  // Production sender address. Falls back to Resend's onboarding sender
  // when unset. Development and test do not send mail. See config/mailer.ts.
  RESEND_FROM_EMAIL: z.string().optional(),

  // The canonical frontend URL: used for the password-reset link
  // (auth.service.ts) and as the OAuth success redirect. Exactly one value,
  // because a redirect can only have one destination. CORS is a separate
  // concern, see CORS_ORIGINS below.
  ORIGIN_URL: z.string().min(1, "ORIGIN_URL is required"),

  // Every browser origin allowed to make credentialed requests, as a
  // comma-separated list. ORIGIN_URL is always allowed implicitly, so this
  // only needs the *extra* origins (e.g. http://localhost:3000 alongside a
  // deployed frontend). Replaces the old IGNORE_ORIGINS allow-everything
  // escape hatch, which turned local dev into a wildcard CORS policy.
  CORS_ORIGINS: z
    .string()
    .optional()
    .transform((value) =>
      (value ?? "")
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),

  // Where uploaded images go (event covers). With a Vercel Blob read-write
  // token, the browser uploads straight to Blob using a short-lived token this
  // API mints, so images never pass through (or get stored in) the database or
  // the serverless function. Without it, development and test fall back to the
  // local disk (UPLOADS_DIR, default `.uploads` next to the API), and a
  // production API answers `503` to an upload request. See
  // modules/uploads/upload.service.ts.
  BLOB_READ_WRITE_TOKEN: z.string().optional(),
  UPLOADS_DIR: z.string().optional(),

  // The `Domain` attribute for auth cookies. Set it to the registrable
  // domain shared by the frontend and this API (".karmacircle.org") so one
  // cookie covers www/dev/api. Leave it UNSET for localhost: an explicit
  // `Domain=localhost` is rejected by Chrome, and a host-only cookie is
  // what local dev actually wants. See auth.cookies.ts.
  ORIGIN_DOMAIN: z.string().optional(),

  // Error reporting (config/sentry.ts). Unset means no reporting. The
  // environment label tells dev and prod reports apart, because both deploys
  // run with NODE_ENV=production.
  SENTRY_DSN: z.string().optional(),
  SENTRY_ENVIRONMENT: z.string().optional(),
});

function loadEnv() {
  const parsed = envSchema.safeParse(process.env, {
    error: errorMessages,
  });

  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }

  return parsed.data;
}

export const env = loadEnv();
export type Env = typeof env;
