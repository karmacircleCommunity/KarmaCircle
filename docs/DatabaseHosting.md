# Database hosting

The API stores everything in PostgreSQL and finds it through one variable, `DATABASE_URL`.
Nothing in the code depends on a particular provider.

## Where it can run

| Option | Good for | Connection string notes |
|---|---|---|
| Homebrew (or your system's package) | Everyday development | `postgresql://localhost:5432/karmacircle_dev`; your own user, no password |
| Docker or OrbStack | Development without installing PostgreSQL | `docker compose -f docker-compose.local.yml up -d`, then `postgresql://karmacircle:karmacircle@localhost:5432/karmacircle_dev` |
| [Neon](https://neon.com) | **Recommended** for dev and production | Pooled string (host contains `-pooler`) for the API; direct string for migrations and backups |
| [Supabase](https://supabase.com) | An alternative with a dashboard and extras | Transaction pooler string for the API; session pooler or direct string for migrations (the direct host needs IPv6, which GitHub's runners lack) |
| [Railway](https://railway.com) | If the app is already hosted there | The service's `DATABASE_URL`; use its public URL from outside Railway |
| Self-hosted | Your own server | Require TLS (`?sslmode=require`), put a pooler such as PgBouncer in front of serverless functions, and take your own backups |

PostgreSQL 17 is what development and CI use.
Production runs on Neon in Singapore (2026-11-30), and started with an empty database.
Check each provider's current plan and limits before choosing; they change.

## Recommended: Neon free plan

Use **two projects**, one for dev and one for production, so a mistake in one cannot touch the other and each has its own allowance.

From [Neon's free plan limits](https://neon.com/faqs/free-plan-limits-and-quotas), as checked on 2026-11-29:

- 100 CU-hours of compute per project per month, and 1 GB of storage per project.
- Compute scales to zero after 5 minutes without queries, and the free plan cannot turn that off.
- A 6 hour restore window.
- A project that uses up its monthly compute is suspended until the next month.

### Region

KarmaCircle runs in Singapore:

| Part | Region | Set in |
|---|---|---|
| Neon database, dev and production | AWS Asia Pacific 1, Singapore (`ap-southeast-1`) | Chosen when the Neon project is created |
| API on Vercel | `sin1` | [vercel.json](../apps/api/vercel.json) |
| Worker on Render | Singapore | Chosen when the Render service is created |

Keep the database next to the API, not next to the user.
A user's request crosses the long distance to the API once, while the API can query the database several times for that one request.
Singapore is the choice that keeps both close to users in India.

A Neon project's region cannot be changed later, so moving means creating a new project and copying the data across.
The `regions` value in `vercel.json` takes effect on the next deploy of the code that contains it.

### Two connection strings

| Name | Which string | Used by |
|---|---|---|
| `DATABASE_URL` | **Pooled** (`...-pooler...`) | The API on Vercel. Many function instances share a small number of real connections |
| `DATABASE_URL_DIRECT` | **Direct** (no `-pooler`) | Migrations, `pg_dump`, `psql` and DBeaver |

Copy both from the project's Connect dialog.
Keep `?sslmode=require`.
The API and `db:migrate` read it as `sslmode=verify-full` (`apps/api/src/config/connection-string.ts`), which is what `pg` 8 already does, so the server certificate stays verified after a `pg` upgrade.
A string with `uselibpqcompat=true` is left as written.
Never commit either one.

### Scale to zero

The first query after an idle period waits for the database to wake, so that request is slower.
The API allows 15 seconds to connect.

Anything that queries the database every few minutes keeps it awake.
At the smallest size (0.25 CU), a project awake all month needs about 180 CU-hours, which is more than the free allowance.
So:

- Point frequent uptime checks at `GET /health/live`. It answers without touching the database, including on a cold Vercel instance.
- Use `GET /health`, which runs `select 1`, rarely (hourly or less) or only when something looks wrong.
- Wake the worker when there is work, plus an occasional safety call, never every few minutes ([worker setup](../apps/worker/README.md)).

## Migrations

The SQL files in `apps/api/migrations/` define the schema.
`pnpm db:migrate` applies the ones a database has not had yet; running it again does nothing.
Nothing migrates on boot.

From `apps/api`, against any database:

```bash
DATABASE_URL="<direct connection string>" pnpm db:migrate
```

### On deploy

The two API deploy workflows run the migrations before the Vercel deploy and stop if they fail.
Add these repository secrets (GitHub, Settings, Secrets and variables, Actions):

| Secret | Value | Workflow |
|---|---|---|
| `DATABASE_URL_DIRECT` | Production project, direct string | `api-production.yml` |
| `DATABASE_URL_DIRECT_DEV` | Dev project, direct string | `api-production-dev.yml` |

A deploy fails with a clear message while its secret is missing.

The new schema is live for a short while before the new code is, and a failed deploy leaves it that way.
So write each migration to work with the code already running: add first, and remove or rename in a later release.

### Changing the schema

1. Edit the table in the module's `.model.ts`.
2. From `apps/api`, run `pnpm db:generate --name=what_changed`.
3. Read the generated SQL, and commit it with the code.
4. Run `pnpm db:migrate` locally.

## Environment variables

Set these on each API deployment (Vercel project settings, marked sensitive).
[.env.example](../apps/api/.env.example) explains each one.

| Variable | Needed | Value |
|---|---|---|
| `DATABASE_URL` | yes | Pooled connection string |
| `JWT_SECRET`, `SECRET_KEY` | yes | Long random strings, different per environment |
| `CLIENT_ID`, `CLIENT_SECRET`, `CALLBACK_URL`, `successURL` | yes | Google sign-in |
| `ORIGIN_URL` | yes | The web app's address |
| `ORIGIN_DOMAIN`, `CORS_ORIGINS` | as needed | Cookie domain and extra origins |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | production | Password reset email |
| `WORKER_URL`, `WORKER_WAKE_SECRET` | with the worker | Where the worker listens, and the shared secret |
| `BLOB_READ_WRITE_TOKEN` | production | Image uploads |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | for payments | Razorpay |
| `SENTRY_DSN`, `SENTRY_ENVIRONMENT` | optional | Error reporting for unexpected 500s; `SENTRY_ENVIRONMENT` tells dev from prod |
| `NODE_ENV` | `production` on the production deployment | Turns real email on |

The worker has its own list in [its README](../apps/worker/README.md).

## Backups

Neon's restore window (6 hours on the free plan) covers a recent mistake: restore or branch the project to a moment before it, from the Neon console.
It is not a backup you keep.
Take your own dump before a risky migration, and on a schedule for production.

Use a `pg_dump` at least as new as the server (`brew install postgresql@17` provides one):

```bash
pg_dump "$DATABASE_URL_DIRECT" --format=custom --no-owner --file="karmacircle-$(date +%F).dump"
```

Restore into an **empty** database, and check it before pointing anything at it:

```bash
pg_restore --no-owner --exit-on-error --dbname="$TARGET_DATABASE_URL" karmacircle-2026-01-31.dump
```

A dump holds personal data and password hashes.
Keep it private and out of the repository.

## Your own free database in 10 minutes

1. Sign up at [neon.com](https://neon.com) and create a project (PostgreSQL 17, the region nearest to where the API will run, which is your own computer here).
2. In the Connect dialog, copy the pooled string and the direct string.
3. Clone the repository and run `pnpm install --frozen-lockfile`.
4. Copy `apps/api/.env.example` to `apps/api/.env` and set `DATABASE_URL` to the pooled string.
5. Create the tables, from `apps/api`:

```bash
DATABASE_URL="<direct connection string>" pnpm db:migrate
```

6. Load demo data, if you want some.
   This creates accounts whose password is published in the seed script, so never do it on production or on anything people can reach.

```bash
pnpm db:seed --allow-remote
```

7. Copy `apps/web/.env.example` to `apps/web/.env`, run `pnpm dev` from the repository root and open `http://localhost:5050/health`.
   It should answer `{"status":"ok","postgres":"connected"}`.

To browse the data, add a PostgreSQL connection in DBeaver (or any client) with the direct string's host, database, user and password, with SSL on.
