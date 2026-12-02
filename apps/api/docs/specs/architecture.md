# Architecture

## Two entry points, one app

[src/app.ts](../../src/app.ts)'s `createApp()` builds and returns the fully-configured Express `app` — every middleware, every mounted route, the error handlers. Nothing else in the repo builds a second copy of this stack, so the two ways this API actually runs both go through it:

**`src/app.ts` must keep a default-exported handler.** Vercel recognises `src/app.ts` as a zero-config Express entrypoint: the build fails with `No entrypoint found which imports express` without one, and the deployed function runs it directly for `GET /` (only `/`; every other path goes through `api/index.ts`). With no default export, the root URL answered 500 `FUNCTION_INVOCATION_FAILED` on both live APIs until 2026-11-19. Renaming the file breaks the build, and a `/` rewrite did not help, so the file now ends with a default handler that builds the app on first use. That path does not wait for the database, which `GET /` does not need.

- **[src/server.ts](../../src/server.ts)** - the traditional path (`pnpm start` / `pnpm dev`). Calls `connectToDatabase()`, then `createApp().listen(env.PORT)`, and registers `SIGTERM`/`SIGINT` handlers that close the HTTP server and the database pool before `process.exit(0)` (graceful shutdown; in-flight requests get to finish, no new connections are accepted).
- **[api/index.ts](../../api/index.ts)** - the Vercel serverless entry point (`vercel.json` rewrites every request to `/api`). Builds the same `createApp()` app once at module load (cold start), then on each invocation awaits a **module-scoped** connection gate (`createConnectionGate()`) before calling `app(req, res)` directly as a raw Node request handler (no `.listen()`, Vercel's runtime owns the HTTP server). Creating the gate once, outside the handler function, is what lets a warm serverless instance skip the connection check on every invocation; only a cold start pays for it. A failed attempt is forgotten, so the next request retries instead of failing until the instance restarts (fixed November 2026, was O-1); the request that hit the failure gets `503 { message: "Service temporarily unavailable" }`.

Both entry points read configuration through [src/config/env.ts](../../src/config/env.ts) (see below) and log through [src/config/logger.ts](../../src/config/logger.ts) (`pino`, pretty-printed in `development`, silent in `test`, structured JSON otherwise).

## Middleware stack (`createApp()`, in order)

1. `helmet()` — standard security headers.
2. `compression()` — gzip response bodies.
3. `pinoHttp({ logger })` — structured request/response logging. The logger redacts the `Cookie` and `Authorization` request headers and the `Set-Cookie` response header (`REDACTED_LOG_PATHS` in `logger.ts`), so a session token never reaches the logs.
4. `cors(...)` — see "CORS" below.
5. `express.json({ limit: "1mb" })` (images are uploaded to object storage, never sent in a JSON body; was 10 MB until November 2026, S-4), then `express.urlencoded({ extended: false })`.
6. `cookieParser()` — required for `req.cookies.Token` (see [auth.md](./auth.md)) to exist anywhere downstream.
7. `passport.initialize()` — required for the Google OAuth route (`passport.authenticate("google", ...)` in `auth.routes.ts`); note there's no `passport.session()` — OAuth is `{ session: false }`, so Passport never touches `req.session` and this app has no server-side session store at all.
8. (Before this, `app.set("trust proxy", 1)` so `req.ip` is the real client behind Vercel; without it every client shared one rate-limit bucket.) `apiLimiter` (`src/middleware/rate-limit.ts`) - a **global** rate limit, 300 requests / 15 min per IP, applied to every route below it. `authLimiter` (20 requests / 15 min) is a second, stricter limiter applied only inside `auth.routes.ts` on top of the global one. `apiLimiter` counts in each server's memory; `authLimiter` and the route limiters (see "Limits against abuse") count in PostgreSQL (table `rate_limits`, one row per limiter and client address or account, expired rows deleted by the store at most once per window) through `src/middleware/postgres-rate-limit-store.ts`, so every Vercel instance shares one count (S-2, November 2026), and a database error lets the request through. All of them are `skip`ped when `env.NODE_ENV === "test"`, so Jest runs never trip them regardless of how many requests one test file makes.
   When uploads go to local disk (development and test), `/uploads/files` is served statically right after this.
9. `GET /` → `"HELLO FROM API"` (plain text, liveness smoke check) and `GET /health` → `{ status: "ok", postgres: "connected" }` with `200`, or `{ status: "unavailable", postgres: "disconnected" }` with `503` (PostgreSQL is asked with `select 1` on every call, not cached; the 503 lets an uptime monitor alert), both **unauthenticated, unversioned**, mounted before the module routers.
   `GET /health/live` → `{ status: "ok" }` always, without touching the database, for frequent uptime checks; `api/index.ts` skips its connection gate for it ([hosting notes](../../../../docs/DatabaseHosting.md#scale-to-zero)).
10. In `test`, `POST /__test__/reset` and `GET /__test__/last-reset-url`; in `development`, the loopback-only `GET /__dev__/last-reset-url`.
    Then `/docs`: one explicit route per file in `swaggerUiAssets`, followed by `swagger-ui-express` serving `swaggerSpec` (see `swagger.ts` under "Config").
11. `routes` (`src/routes/index.ts`) — every module router, see the table below.
12. `notFoundHandler` — catches anything unmatched, `404` + `STATUS_MESSAGE.NOT_FOUND`.
13. `errorHandler` — the single place that turns a thrown/rejected error into an HTTP response; see "Error handling" below. Must stay last (Express identifies error-handling middleware by its 4-arg signature and by *registration order* being after everything else).

### CORS

`origin` is a callback that checks the caller against a real allowlist, built once at startup as `new Set([env.ORIGIN_URL, ...env.CORS_ORIGINS])`.
A request whose `Origin` is on the list gets that origin echoed back; anything else gets no `Access-Control-Allow-Origin` header at all, which is how a CORS denial is expressed (the browser blocks the response).
Requests with no `Origin` header, such as curl or server-to-server calls, are allowed through, since CORS is a browser mechanism and there is no browser origin to protect.
`credentials: true` is required for the frontend's `withCredentials: true` axios calls to send and receive the `Token` cookie, and it also means a `*` wildcard is never a legal answer here, so the list has to be genuine.

This replaced a callback that always answered with the single configured `ORIGIN_URL` no matter who asked, plus an `IGNORE_ORIGINS` flag that allowed **every** origin.
That pairing had no way to express "these two specific origins", so local development ran on a wildcard CORS policy.
`CORS_ORIGINS` is a comma-separated list of *additional* origins; `ORIGIN_URL` is always allowed implicitly, so a typical deployment leaves `CORS_ORIGINS` empty.

## Limits against abuse

Added 2026-11-29.
All counts live in the `rate_limits` table, are skipped when `NODE_ENV` is `test`, and have not been covered by a test.
The two payment order routes share one count, and each daily budget runs for 24 hours from its first use.

Route limits (`src/middleware/rate-limit.ts`), on top of the general and sign-in limiters:

| Route | Limit | Counted per |
|---|---|---|
| `POST /auth/signup` | 10 an hour | address |
| `POST /auth/forgot-password` | 5 an hour | address |
| `POST /user/report` | 5 an hour | address |
| `POST /payment/razorpay`, `POST /payment/organizations/:handle/order` | 10 in 15 minutes | address |
| `POST /organizations/:handle/analytics/profile-view` | 60 in 15 minutes | address |
| `POST /events/create` | 20 a day | account |
| `POST /uploads/event-covers` | 20 a day | account |

Daily budgets (`DAILY_LIMITS` in `src/middleware/budget.ts`):

| Budget | Per day | Over the limit |
|---|---|---|
| Queued emails | 500 | not queued, logged |
| Queued emails to one address | 20 | not queued, logged |
| Invitations by one account / by everyone | 50 / 60 | `429`, nothing saved |
| New organization reminders | 20 | not sent |
| Password reset emails (also one per account in 10 minutes) | 20 | same answer as success, nothing sent |
| Stored profile views | 5000 | not counted |

`POST /product/addproduct` answers `404` in production, because it needs no sign-in.

## Config (`src/config/`)

- **`env.ts`** - a Zod schema (`envSchema`) validates `process.env` once at module load; `loadEnv()` throws a formatted multi-line error (one bullet per bad/missing var) if validation fails, so the process refuses to start with a broken config rather than surfacing `undefined` deep in a request handler later. `PORT` defaults to `5000`; `DATABASE_URL`, `JWT_SECRET`, `SECRET_KEY`, `CLIENT_ID`, `CLIENT_SECRET`, `CALLBACK_URL`, `successURL` and `ORIGIN_URL` are required with no default. `ORIGIN_DOMAIN` is **optional**, and leaving it unset is meaningful rather than lazy: it makes auth cookies host-only, which is what localhost needs (see [auth.md](./auth.md)). `CORS_ORIGINS` is optional too, and transforms from a comma-separated string into a trimmed array. `SECRET_KEY` is validated as required but **not read anywhere else in the codebase** - grep confirms only `env.ts` references it; likely vestigial (perhaps once used for `express-session` or a different signing scheme) - don't assume it does anything today.
  `NODE_ENV` defaults to `development`.
  `WORKER_URL`, `WORKER_WAKE_SECRET`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `BLOB_READ_WRITE_TOKEN`, `UPLOADS_DIR`, `SENTRY_DSN` and `SENTRY_ENVIRONMENT` are optional (the last two turn on error reporting of unexpected 500s, see `src/config/sentry.ts`): see [jobs.md](./jobs.md), [payments.md](./payments.md), [auth.md](./auth.md) and [events.md](./events.md#cover-images-november-2026-db-1).
- **`database.ts`** - the PostgreSQL side: one `pg` pool (at most 5 connections, idle ones closed after 10 seconds, 15 second connect timeout so a database that scaled to zero can wake), the Drizzle client `db`, `connectToDatabase()`, `isDatabaseConnected()`, `closeDatabase()`, and `createConnectionGate(connect)`, which runs one attempt at a time, shares it between concurrent requests, and clears it when it fails.
  The pool and `drizzle.config.ts` pass the connection string through `withVerifiedSsl` (`connection-string.ts`), which turns `sslmode=prefer`, `require` and `verify-ca` into `verify-full` and silences `pg`'s startup warning.
- **`logger.ts`** — see above.
- **`passport.ts`** — registers exactly one strategy, `GoogleStrategy`, wired to `authService.findOrCreateGoogleUser`. See [auth.md](./auth.md#google-oauth-flow) for the full callback flow, including the `req.query.state` → `userType` smuggling.
- **`swagger.ts`** — globs `*.routes.ts` (or `*.routes.js` post-build — `__filename.endsWith(".js")` decides which) under `src/modules/**` for `@openapi` JSDoc blocks. `securitySchemes.cookieAuth` documents the `Token` cookie; individual route blocks opt into `security: [{ cookieAuth: [] }]` by hand — nothing enforces that a route actually protected by `requireAuth` remembers to declare this, so treat the Swagger doc as best-effort, not authoritative, for "is this route protected."
  The page's stylesheet, scripts and icons are listed in `swaggerUiAssets` and served by explicit routes in `app.ts`, because the Vercel build only ships files the code names.
  On 2026-11-30 the deployed `/docs` page was blank, because those requests returned the page's HTML.
  The explicit routes fix that, and have been live in production since 2026-11-30.

## Error handling

[src/middleware/error-handler.ts](../../src/middleware/error-handler.ts) exports `AppError` (a typed `{ statusCode, message }` throwable — every module's service layer throws this for expected failure cases: not found, conflict, unauthorized, etc.) and the terminal `errorHandler` middleware, which pattern-matches the caught error in this order:

1. `AppError` → its own `statusCode` + `message`.
2. `ZodError` (a `validate()` middleware failure that reached here — see below) → `400` with a `{ path, message }[]` array built from `err.issues`.
3. A duplicate key (PostgreSQL `23505`), e.g. a race on a unique column → `409` generic message.
4. Text PostgreSQL cannot store, a NUL character (`22021`, `22P05`) → `400` "Validation failed".
5. A body parser error that carries its own 4xx status → that status with a short message.
6. Anything else → logged via `logger.error`, `500` with the generic `STATUS_MESSAGE.INTERNAL_SERVER_ERROR` (never leaks the raw error to the client). A database error is logged without its query parameters or row contents (`toLoggableError` in `src/db/errors.ts`), because those can hold password hashes and email addresses.

Every route handler is wrapped in [`asyncHandler`](../../src/utils/async-handler.ts), which `.catch(next)`s a rejected promise so an `await`ed throw inside a controller/service reaches this chain instead of crashing the process or hanging the request. `asyncHandler<Req>` is generic so a route that runs after `requireAuth` can be typed `asyncHandler<AuthenticatedRequest>(handler)` — see [auth.md](./auth.md#requireauth-middleware).

Note: `validate()` ([src/middleware/validate.ts](../../src/middleware/validate.ts)) calls `schema.parse(...)` directly (not `.safeParse`), so a validation failure **throws synchronously inside Express middleware**, not inside an `asyncHandler`-wrapped async function. Express 4 does catch a synchronous throw from regular (non-async) middleware and forward it to the error-handler chain on its own, so this still reaches `errorHandler`'s `ZodError` branch correctly — but it's a different mechanism than the `asyncHandler` path, worth knowing if you ever refactor `validate()` to be async.

### Zod rules

The API uses Zod 4 (since 2026-11-30).
[src/utils/validation.ts](../../src/utils/validation.ts) keeps the error wording and accepted input the API had before, so use it in new schemas:

- Default messages come from `errorMessages`, which `validate()` and `env.ts` pass to each parse.
- Limit string length with `.refine(...atLeast(n))` and `.refine(...atMost(n))`, because `.min()` and `.max()` on strings count code points.
  On a `.transform()`ed field wrap them in `aborting`.
- Cap every request array with `.max(n, arraysOnly)`, which rejects an oversized list without validating its items.
- Use `wholeNumber` in place of `.int()` and `isUrl` in place of `.url()`.

Numbers must be finite, so `Infinity` is rejected.

## Pagination

[src/utils/pagination.ts](../../src/utils/pagination.ts) is the one shared mechanism every paginated endpoint uses - `GET /organizations`, `GET /events` (no `uid`/`slug`), `GET /events/mine`, `GET /events/invitations`, `GET /events/{uid}/attendees`, `GET /product/allproducts`. Single-item lookups (`?uid=`, `/:productSlug`, etc.) don't paginate.

- `paginationQuerySchema` (`{ page: number (default 1), limit: number (default 20, max 100) }`, both `z.coerce.number()`) is merged into (or extended by) each of those routes' query-validation schema, so an invalid value (`page=abc`, `limit=500`) fails through the normal `validate()` → `ZodError` → `400` path with no extra error-handling code.
- `toSkipLimit({ page, limit })` converts to an offset and limit pair.
- `buildPaginationMeta({ page, limit, total })` returns `{ page, limit, total, totalPages }` for the response envelope.
- Every affected service function returns `{ data, total }` (one page query and one count run together, not two sequential awaits), and every affected controller responds `{ data, pagination: buildPaginationMeta(...) }` instead of a bare array - this is a deliberate, intentional response-shape change from what these routes used to return (a bare array); see [known-issues.md](./known-issues.md#pagination) for which frontend call sites (if any) need updating for it.

## Routing table

[src/routes/index.ts](../../src/routes/index.ts) mounts each module's router at a base path:

| Base path | Router | Notes |
|---|---|---|
| `/user` | `users` routes, **then** `reports` routes (both mounted at `/user`) | `GET /user/profile`, `PATCH /user/update`, `PATCH /user/complete` (users) + `POST /user/report` (reports) — two different modules sharing one path prefix |
| `/auth` | `auth` routes | signup/signin/update-password/Google OAuth/logout |
| `/organizations` | `organizations` routes | directory, `/taxonomy`, `/me`, `/dashboard`, `/{handle}`, follow and profile-view routes ([organizations.md](./organizations.md#routes)) |
| `/payment` | `payments` routes | `POST /payment/razorpay`, `POST /payment/organizations/{handle}/order` and `/verify` |
| `/product` | `products` routes | `POST /product/addproduct`, `GET /product/allproducts`, `POST /product/cart/add`, `GET /product/:productSlug` |
| `/events` | `events` routes | `GET /events`, `POST /events/create`, `PATCH /events/:uid`, `POST /events/:uid/cancel` (plus join, leave, registration, `/events/:uid/attendees`, check-in, CSV export, approve, decline, invites, publish, unpublish, delete a draft, `/events/mine` and `/events/invitations`) |
| `/uploads` | `uploads` routes | `POST /uploads/event-covers`, `PUT /uploads/local/{token}` |

See [api-contract.md](./api-contract.md) for the full method+path+body+response reference and how each of these lines up against what the frontend actually calls.

## Data layer

PostgreSQL is the only database.
MongoDB and Mongoose were removed on 2026-11-29; its data was not copied.

### PostgreSQL

Everything the API stores lives in PostgreSQL, through [Drizzle ORM](https://orm.drizzle.team/) on the `pg` driver.

| Table | Owner |
|---|---|
| `users` | [users.md](./users.md) |
| `organizations`, `organization_follows`, `organization_analytics_events` | [organizations.md](./organizations.md) |
| `organization_view_daily` | written by the worker, see [jobs.md](./jobs.md) |
| `events`, `event_registrations`, `event_invites` | [events.md](./events.md) |
| `jobs` | [jobs.md](./jobs.md) |
| `payment_orders` | [payments.md](./payments.md) |
| `products` | [products.md](./products.md) |
| `problem_reports` | [reports.md](./reports.md) |
| `rate_limits` | `src/middleware/rate-limit.model.ts` |

- A module's tables are defined in its `<name>.model.ts`, and `src/db/schema.ts` gathers them for drizzle-kit.
- The SQL under `apps/api/migrations/` is the source of truth for a database.
  Change a table in code, run `pnpm db:generate`, read the SQL, commit both, then run `pnpm db:migrate` against each database.
  Nothing migrates a database on boot; the API deploy workflows run the migrations before each deploy ([hosting notes](../../../../docs/DatabaseHosting.md#on-deploy)).
- Primary keys are `uuid`, except `jobs` (a bigint identity), `rate_limits` (its text `key`) and `organization_view_daily` (handle and day).
  Public identifiers are unchanged: usernames, organization handles and event `uid`s.
- Emails link organizations and follows to accounts (`organizations.owner_email`, `organization_follows.follower_email`), with foreign keys that cascade; event registrations point at `users.id`.
- There is no time-to-live index, so expired rows are deleted by the code that writes them (`src/db/cleanup.ts`): rate limit rows once per window (daily budget rows once a day), profile views older than a year once a day, each per server instance and only when that code runs.
  The worker deletes finished jobs ([worker spec](../../../../docs/specs/worker.md#how-a-job-runs)).
- Deployments use the provider's pooled connection string.
- `src/db/` also holds the error helpers, the null-stripping row mapper and the test-only table reset.

Read the `.model.ts` files for the indexes.
Not every filter has one: the event `mode`, `type` and `access` filters and the text searches are unindexed.
Superseded: this line said every filtered or sorted column was indexed.

## Build, lint, test, deploy

The commands below are run from `apps/api`.

- **`pnpm dev`** - `tsx watch src/server.ts`, hot-reloads on file change.
- **`pnpm build`** - `tsc -p tsconfig.json`, emits `dist/`. `tsconfig.json` includes `src/**/*.ts` and `api/**/*.ts`, excludes `tests/**/*.ts` - the test suite is never part of the production build.
- **`pnpm db:generate` / `db:migrate` / `db:seed`** - write a migration from the schema, apply migrations to `DATABASE_URL`, and load demo data. Where to host the database and how deploys migrate it: [docs/DatabaseHosting.md](../../../../docs/DatabaseHosting.md).
- **`pnpm start`** - `node dist/src/server.js` (post-build; this is what the `main` field in `package.json` also points at).
- **`pnpm type-check`** - `tsc --noEmit`, not part of `build`; run it explicitly (or via CI) to catch type errors without emitting.
- **`pnpm lint`** - `eslint . --ext .ts` per [.eslintrc.js](../../.eslintrc.js) (`eslint:recommended` + `@typescript-eslint/recommended`, `no-unused-vars` allows a leading-`_`-prefixed ignore pattern - see `_req`/`_next` throughout the middleware for that convention in use).
- **Git hooks**: they live at the repository root. `pnpm install` installs them through the root `prepare` script; the pre-commit hook applies this app's `lint-staged` block to staged files and the commit-message hook runs `commitlint`. Superseded, 2026-11-30: the unused `apps/api/.husky/` copy was removed.
- **Deploy**: `vercel.json` rewrites all traffic to `/api` (→ `api/index.ts`). This is the production path, served at `https://api.karmacircle.org`. `pnpm start` is the fallback for any non-Vercel host (a VM, a container, etc.) - nothing in the codebase assumes one deploy target over the other beyond that one `vercel.json` file.
  `vercel.json` also pins the functions to `sin1` (Singapore), next to the database ([why](../../../../docs/DatabaseHosting.md#region)).
- **One lockfile.**
  The root `pnpm-lock.yaml` decides what CI tests and what the deployed API runs: `installCommand` in `vercel.json` makes `vercel build` install with the pinned pnpm.
  Security overrides go in `overrides` in `pnpm-workspace.yaml`.
  Superseded, 2026-11-30: `apps/api/package-lock.json` was removed.
  Until then `vercel build` installed this app with npm from it, so production could run other versions than CI had tested.
  Production has deployed this way since 2026-11-30.
- **Deploy workflows** run on a push to `main` or `dev` that touches `apps/api/**`, `pnpm-lock.yaml` or `pnpm-workspace.yaml`.
- **Node.js**: CI uses Node 22.
  The production API runs on Node 26 (2026-11-30), because `engines` in `package.json` is `>=18`.

### Testing

See [testing.md](./testing.md) — the full picture (Jest+Supertest's setup, the per-module coverage table, and the separate standalone e2e server `apps/web`'s Playwright suite drives) now lives there. Every module has test coverage as of September 2026.
