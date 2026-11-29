<!-- TOC -->

- [Local dev setup (frontend + backend + database)](#local-dev-setup-frontend--backend--database)
  - [0. Prerequisites](#0-prerequisites)
  - [1. Install dependencies](#1-install-dependencies)
  - [2. Start the database](#2-start-the-database)
  - [3. Set up the backend (`apps/api`)](#3-set-up-the-backend-appsapi)
  - [4. Set up the frontend (`apps/web`)](#4-set-up-the-frontend-appsweb)
  - [5. Run both](#5-run-both)
  - [6. Verify it's actually working](#6-verify-its-actually-working)
  - [Stopping / cleaning up](#stopping--cleaning-up)
  - [Known gotchas](#known-gotchas)

<!-- /TOC -->

# Local dev setup (frontend + backend + database)

This guide starts both apps against a PostgreSQL server running on your computer.
To use a hosted database instead, or to set up one for a deployment, see [DatabaseHosting.md](./DatabaseHosting.md).
It does not need a hosted database account, production credentials, or personal data.

## 0. Prerequisites

- Node.js 20.19+ or 22.12+, and pnpm 11.22.0 as pinned in the root package manifest.
- PostgreSQL 17, installed locally (for example with Homebrew), or the optional Docker shortcut below.

## 1. Install dependencies

From the repository root, install the pinned pnpm version and workspace dependencies:

```bash
npm install --global pnpm@11.22.0
pnpm install --frozen-lockfile
```

## 2. Start the database

It does not need existing records.

With Homebrew:

```bash
brew install postgresql@17
```

```bash
brew services start postgresql@17
```

```bash
/opt/homebrew/opt/postgresql@17/bin/createdb karmacircle_dev
```

Confirm it answers:

```bash
/opt/homebrew/opt/postgresql@17/bin/pg_isready
```

Or use Docker as a shortcut if you have a Docker-compatible runtime (such as OrbStack) installed and running:

```bash
docker compose -f docker-compose.local.yml up -d
```

This starts `postgres:17` on `localhost:5432` (user and password `karmacircle`, database `karmacircle_dev`) with a named volume so your local data survives restarts.
Set `DATABASE_URL` in step 3 to `postgresql://karmacircle:karmacircle@localhost:5432/karmacircle_dev` if you use it.
This local-only database is not used in CI or production.

## 3. Set up the backend (`apps/api`)

```bash
cp apps/api/.env.example apps/api/.env
```

The example file contains working local defaults for the API and the local database.
It contains development-only placeholder secrets, not credentials for a real account or deployment.
Keep these values local and use a separate development database.
Never point `DATABASE_URL` at production or a database containing important personal data.

| Variable | Local setting | Notes |
|---|---|---|
| `DATABASE_URL` | `postgresql://localhost:5432/karmacircle_dev` | Local PostgreSQL from step 2. |
| `PORT` | `5050` | API port; keep callback and frontend URLs in sync if changed. |
| `WORKER_URL`, `WORKER_WAKE_SECRET` | `http://localhost:8080`, empty | Optional. Where the Go worker listens ([apps/worker](../apps/worker/README.md)). Without a worker, queued email waits in the `jobs` table; locally nothing is sent either way. |
| `JWT_SECRET`, `SECRET_KEY` | Local-only placeholders in example | Required to boot. Replace with random local values before using real accounts; never reuse in production. |
| `CLIENT_ID`, `CLIENT_SECRET` | Local placeholders in example | Required to boot, but Google sign-in works only with your own Google Cloud OAuth credentials and registered callback. |
| `CALLBACK_URL` | `http://localhost:5050/auth/google/callback` | Must match API port and Google Cloud callback when using OAuth. |
| `successURL` | `http://localhost:3000/` | OAuth redirect destination. |
| `ORIGIN_URL` | `http://localhost:3000` | Frontend origin, CORS origin, and password-reset link base. Keep `http` for local auth cookies. |
| `CORS_ORIGINS` | Empty | Optional comma-separated extra browser origins. Leave empty for the default local setup. |
| `ORIGIN_DOMAIN` | Empty | Keep empty for localhost so the browser accepts auth cookies. |
| `BLOB_READ_WRITE_TOKEN` | Empty | Keep empty locally. Event cover images are then saved to `apps/api/.uploads` and served by the API itself, so image upload works offline. Deployments set a Vercel Blob token. |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Empty | Optional. Add test-account keys only when testing payments. |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | Empty | Not needed locally. Development captures reset links and does not send email. |
| `NODE_ENV` | Defaults to `development` | Do not set to `production` for local development. |

If you want real Google sign-in, set `CLIENT_ID` and `CLIENT_SECRET` from your own Google Cloud project and register the exact `CALLBACK_URL` there.
Never use production OAuth credentials for local development.

Create the PostgreSQL tables, then load demo data (run both from `apps/api`):

```bash
pnpm db:migrate
```

```bash
pnpm db:seed
```

`pnpm db:seed` writes demo accounts, organizations, events, products and reports.
The demo accounts share one published password, written in the seed scripts, so keep them on local or throwaway databases.
Run `pnpm db:migrate` again after pulling a change that adds a file under `apps/api/migrations/`.

## 4. Set up the frontend (`apps/web`)

```bash
cp apps/web/.env.example apps/web/.env
```

The example file sets `VITE_API_URL` to the local API.
Keep it in sync with the API `PORT` if you change that port.

```
VITE_API_URL="http://localhost:5050"
```

`VITE_RAZORPAY_KEY_ID` can stay empty unless testing payments.
`VITE_GEOAPIFY_API_KEY` is optional and client-visible; use your own provider key with suitable restrictions, or leave it empty to use plain text address input.

## 5. Run both

Run both apps from the repository root:

```bash
pnpm dev
```

The root command runs each app's `dev` script through Turborepo.
The API uses port `5050`; the frontend uses port `3000`.
Stop both with `Ctrl-C`.

## 6. Verify it's actually working

```bash
curl http://localhost:5050/health
# {"status":"ok","postgres":"connected"}
```

This confirms the API and its database connection.
`GET /health/live` answers without touching the database.
The frontend development server reports `http://localhost:3000/` when ready.
No browser account or real email is needed for this startup check.
`http://localhost:5050/docs` provides Swagger UI when you want to inspect API routes.

## Stopping / cleaning up

- Stop the dev servers: `Ctrl-C` in each terminal.
- If using Docker, stop the database while keeping its data: `docker compose -f docker-compose.local.yml stop`.
- Remove the Docker container and volume only when you intend to erase its data: `docker compose -f docker-compose.local.yml down -v`.

## Known gotchas

- **Port 5000 is often already taken on macOS** by the system's AirPlay Receiver (`ControlCenter` process) - you'll get `EADDRINUSE` even though nothing in this repo is using it. Easiest fix: run the backend on a different port (this guide uses `5050`), rather than disabling AirPlay Receiver. Check what's squatting on a port with `lsof -i :5000 -sTCP:LISTEN`.
- Google OAuth placeholders in `apps/api/.env.example` let the API boot but cannot authenticate users. Use your own Google Cloud OAuth credentials only if you want to test Google sign-in.
- Razorpay keys are optional in `src/config/env.ts`; local development and tests can run without them.
