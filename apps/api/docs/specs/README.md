# KarmaCircle Backend — Feature Specs

This directory is a map of the codebase for AI coding agents and new contributors.
Each file documents one module: what it does, which files implement it, the exact request/response shapes, and any known gaps or inconsistencies.
These specs describe the code as it exists today, including its rough edges — they are not aspirational.
When you change a module, update its spec file in the same change so this map stays trustworthy.

This directory mirrors the structure of the frontend's own `docs/specs/` (see below) on purpose, so an agent working across both apps finds the same shape of map in each.

## What this project is

This is `karmacircle-api`, the Express/TypeScript/PostgreSQL backend for **KarmaCircle**, a platform that connects NGOs, charities, organizations, and individual users.
It's one of three apps in this monorepo - its consumer is [apps/web](../../../web) (package name `karmacircle-frontend`), a Vite + React SPA.
There is no server-rendered UI in this repo — it is a pure JSON API.
See [../../../../CLAUDE.md](../../../../CLAUDE.md) for how the two apps relate and how to read the frontend's own graph/specs when a change touches both sides.

## Tech stack

- **Express 4** on **Node** (`engines` is `>=18`; CI uses Node 22 and the production API runs on Node 26 as of 2026-11-30), written in **TypeScript** (`strict: true`), compiled with `tsc` for production and run via `tsx watch` in dev.
  The Go worker in `apps/worker` sends the email this API queues ([jobs.md](./jobs.md)).
- **PostgreSQL** via **Drizzle ORM** and `pg` for everything stored; SQL migrations in `apps/api/migrations/`.
- **Zod** for request validation (`src/middleware/validate.ts` + one `<module>.validation.ts` per module) — also used to parse/validate `process.env` at startup (`src/config/env.ts`), so a missing/malformed env var fails fast with a readable error instead of `undefined` propagating into runtime code.
- **JWT (`jsonwebtoken`) + a browser cookie named `Token`** for session auth — not sessions/Redis, not `express-session`. See [auth.md](./auth.md).
- **Passport** (`passport-google-oauth20`) for the Google OAuth login flow, mounted alongside the JWT scheme — see [auth.md](./auth.md).
- **bcryptjs** for password hashing (10 salt rounds).
- **Razorpay** SDK for payment-order creation — see [payments.md](./payments.md).
- **Helmet, compression, cors, express-rate-limit, pino/pino-http** for the standard middleware stack — see [architecture.md](./architecture.md).
- **swagger-jsdoc + swagger-ui-express** — every route file carries `@openapi` JSDoc blocks; the generated spec is served at `/docs`. Treat a route's JSDoc block as documentation of intent, not as a guarantee it matches the Zod schema next to it — cross-check both when in doubt.
- **Jest + ts-jest + Supertest** for tests against a local PostgreSQL test database. A separate standalone e2e server (`tests/e2e/server.ts`) serves `apps/web`'s Playwright suite. See [testing.md](./testing.md).
- **Vercel serverless** is the production deploy target (`api/index.ts` wraps `createApp()` as a handler, `vercel.json` rewrites everything to it); `pnpm start` (plain `node dist/src/server.js` after `pnpm build`) is the non-Vercel path. Both boot the exact same `createApp()` from `src/app.ts`. See [architecture.md](./architecture.md).

## Folder structure

The codebase is organized **module-first** under `src/modules/<name>/`, one folder per domain concept: `auth`, `users`, `organizations`, `directory`, `events`, `payments`, `products`, `reports`, `uploads` (event cover images, November 2026), `jobs` (the worker queue; a model and a service, no routes).
Every module folder follows the same file-per-concern pattern (not every module needs every file):

| File | Role |
|---|---|
| `<name>.routes.ts` | Express `Router`, path definitions, middleware wiring, `@openapi` JSDoc |
| `<name>.controller.ts` | Thin HTTP layer — reads `req`, calls the service, shapes the response. No business logic. |
| `<name>.service.ts` | Business logic and all database queries |
| `<name>.validation.ts` | Zod schemas + their inferred `z.infer` types, used by both `validate()` middleware and the controller's request-body casts |
| `<name>.model.ts` | The module's own Drizzle tables, only in modules that own data; `directory` and `auth` own none |

`src/config/` (env, database, logger, mailer, passport, swagger), `src/db/` (schema list and database helpers), `src/middleware/` (auth, budget, error-handler, rate-limit and its PostgreSQL store, validate), `src/constants/` (`STATUS_CODE`/`STATUS_MESSAGE`), and `src/utils/` (`asyncHandler`, `pagination`) hold everything shared across modules - see [architecture.md](./architecture.md) for what each does.
`src/routes/index.ts` mounts every module's router onto its base path; `src/app.ts` assembles the whole Express app (middleware stack + mounted routes); `src/server.ts` and `api/index.ts` are the two ways that app actually gets served (see [architecture.md](./architecture.md#two-entry-points-one-app)).

## Module map

| Spec | Covers | Owns data? | Auth required? |
|---|---|---|---|
| [architecture.md](./architecture.md) | App shell, middleware stack, config, two entry points, build/deploy | — | — |
| [testing.md](./testing.md) | Jest+Supertest (per-module coverage), and the standalone e2e server `apps/web`'s Playwright suite drives | — | — |
| [auth.md](./auth.md) | Email/password signup+signin, password update, Google OAuth (Passport), JWT issuance, cookie shapes, `requireAuth` middleware | reuses the `users` table | mixed (see file) |
| [users.md](./users.md) | Look up a user (or list individuals) by username, fetch/update/complete the authenticated user's own profile, the shared `users` table (used by `auth`/`organizations`/`directory`/`events`/`products` too) | ✅ `users` (PostgreSQL) | `GET /user/profile`, `PATCH /user/update`, `PATCH /user/complete` |
| [organizations.md](./organizations.md) | The organization's own record: public directory + profile, owner-only setup/edit, follows, profile views, the owner dashboard, the draft→live gate, the tag/domain taxonomy; plus the legacy account-lookup branch | ✅ `organizations`, `organization_follows`, `organization_analytics_events`, `organization_view_daily` (PostgreSQL), owned by a `users` login | `/organizations/me`, `/organizations/dashboard`, the follow routes |
| [directory.md](./directory.md) | Public, unfiltered "list every user" / "list every organization" endpoints - no pagination, no auth | reuses the `users` table | no |
| [events.md](./events.md) | List all events / one event by `uid`, create, edit and cancel an event as the authenticated host, join and leave with an optional capacity, host attendee list, check-in and CSV | ✅ `events`, `event_registrations`, `event_invites` (PostgreSQL) | every route except `GET /events`, which reads the cookie when one is sent |
| [payments.md](./payments.md) | Create a Razorpay order (amount → order id); an organization's real "Support" flow with signature-verified persistence | ✅ `payment_orders` (the sponsorship flow only) | no |
| [products.md](./products.md) | Add a product, list/get products, add a product to a user's cart (writes into `users.cart`) | ✅ `products` | `POST /product/cart/add` only |
| [reports.md](./reports.md) | "Report a problem" form submission, rate-limited per email | ✅ `problem_reports` | no |
| [jobs.md](./jobs.md) | The queue the API writes for the Go worker, and the daily view totals it reads back | ✅ `jobs` | no |
| `uploads` module ([events.md](./events.md#cover-images-november-2026-db-1), [api-contract.md](./api-contract.md)) | Upload tickets for event cover images, and the local disk driver for development and test | no | `POST /uploads/event-covers`; the local `PUT` takes a signed token |
| [api-contract.md](./api-contract.md) | Every route this API exposes, cross-referenced against exactly what the frontend calls (`src/services/ApiEndpoints.ts` / `KarmaCircleApi.ts` in the KarmaCircle repo) — **read this before changing any route path, method, or response shape** | — | — |
| [known-issues.md](./known-issues.md) | Cross-cutting bugs and gaps found while writing these specs (most now resolved — the file tracks what's still open vs. fixed) — read this before touching `auth`/`users` | — | — |

Unlike the frontend, this backend does **not** use a two-tier "short cross-feature summary here, deep colocated `SPEC.md` inside the folder" split.
That one `docs/specs/<module>.md` file serves as the file-by-file deep reference.
If a module ever grows past that, add a colocated `src/modules/<name>/SPEC.md` then, mirroring [the frontend's pattern](../../../../docs/specs/README.md#deeper-colocated-specs), and turn this directory's copy into the short summary.

## How this relates to the frontend's specs

The frontend (`apps/web`, this repo's other app) has its own `docs/specs/` at the repo root describing the same product from the client's point of view — see [../../../../docs/specs/README.md](../../../../docs/specs/README.md).
The two directories are **not automatically kept in sync** — that's exactly what [api-contract.md](./api-contract.md) and [known-issues.md](./known-issues.md) exist to catch and keep visible.
When a change touches both sides (a new field, a changed status code, a renamed route), update the spec file on **both** sides in the same change, the same way each app's own "keep the specs honest" rule already asks for within itself.

## How to use this with an AI agent

Point the agent at the spec for the module it is changing, plus [architecture.md](./architecture.md) for shared middleware/config context.
If the change is driven by (or affects) a frontend call site, also read [api-contract.md](./api-contract.md) and the matching feature spec in the frontend's `docs/specs/` — the frontend specs name the exact endpoint constants and call sites; this repo is the source of truth for what those endpoints actually accept and return.
Where a spec calls out a bug, a dead route, or a contract mismatch, treat that as authoritative unless you've just fixed it — then update the relevant spec file(s) (on whichever side(s) actually changed) in the same change.
