# Local development setup

This is the main guide for running KarmaCircle on your own computer: the web app, the API, PostgreSQL and the Go worker.
The app-specific guides link back here instead of repeating these steps.
You do not need a hosted database, production credentials or personal data.

| Part | Folder | Local address |
| --- | --- | --- |
| Web app (React and Vite) | [`apps/web`](../apps/web) | `http://localhost:3000` |
| API (Express and TypeScript) | [`apps/api`](../apps/api) | `http://localhost:5050` |
| Database (PostgreSQL 17) | schema in [`apps/api/migrations`](../apps/api/migrations) | `localhost:5432` |
| Worker (Go) | [`apps/worker`](../apps/worker) | `http://localhost:8080` |

The commands below are for macOS with Homebrew.
On another system, install the same tools with your own package manager and adjust the PostgreSQL paths.

## 0. Prerequisites

- Git.
- Node.js 22.22.1 or newer.
  CI uses Node.js 22.
  The production API runs on Node.js 26, because `apps/api/package.json` asks only for 18 or newer.
- pnpm 11.22.0, as pinned in the root `package.json`.
- PostgreSQL 17, installed locally or run in a container ([Docker setup](./DockerSetup.md)).
- Go 1.26, only for the worker.
  `apps/worker/go.mod` names the exact minimum version, and a default Go install downloads it when yours is older.

## 1. Clone and install

Clone the repository, or [your fork of it](./CloneSetup.md):

```bash
git clone https://github.com/karmacircleCommunity/KarmaCircle.git
```

```bash
cd KarmaCircle
```

Run every command in this guide from the repository root unless a step says otherwise.

```bash
npm install --global pnpm@11.22.0
```

```bash
pnpm install --frozen-lockfile
```

The install also sets up the Git hooks.
Before a commit they run ESLint and Prettier on the staged web and API code, and they check that the message follows Conventional Commits.

## 2. Start PostgreSQL

```bash
brew install postgresql@17
```

```bash
brew services start postgresql@17
```

```bash
/opt/homebrew/opt/postgresql@17/bin/createdb karmacircle_dev
```

Check that the server answers:

```bash
/opt/homebrew/opt/postgresql@17/bin/pg_isready
```

Intel Macs use `/usr/local/opt` in place of `/opt/homebrew/opt`.

A Homebrew install lets your macOS user connect without a password.
If you prefer a container, follow the [Docker setup](./DockerSetup.md#postgresql-in-a-container) and use the connection string given there.
To use a hosted database instead, see [Database hosting](./DatabaseHosting.md).

## 3. Create the environment files

```bash
cp apps/api/.env.example apps/api/.env
```

```bash
cp apps/web/.env.example apps/web/.env
```

The example files work as they are with a Homebrew database.
Their secrets are local placeholders, not credentials for a real account.
Never commit a `.env` file, and never point `DATABASE_URL` at production or at a database holding important personal data.

### API (`apps/api/.env`)

| Variable | Local value | Notes |
| --- | --- | --- |
| `DATABASE_URL` | `postgresql://localhost:5432/karmacircle_dev` | Required. The database from step 2. |
| `PORT` | `5050` | API port. Defaults to `5000` when unset. |
| `WORKER_URL`, `WORKER_WAKE_SECRET` | `http://localhost:8080`, empty | Optional. Where the worker listens. Without a worker, queued email waits in the `jobs` table. |
| `JWT_SECRET`, `SECRET_KEY` | placeholders | Required to start. Use random values if you use real accounts, and never reuse them in production. |
| `CLIENT_ID`, `CLIENT_SECRET` | placeholders | Required to start. Google sign-in works only with your own Google Cloud OAuth credentials. |
| `CALLBACK_URL` | `http://localhost:5050/auth/google/callback` | Required. Must match the API port and the callback registered in Google Cloud. |
| `successURL` | `http://localhost:3000/` | Required. Where Google sign-in redirects. |
| `ORIGIN_URL` | `http://localhost:3000` | Required. Web app address, used for CORS, redirects and email links. Keep `http` so local cookies work. |
| `CORS_ORIGINS` | empty | Optional extra browser origins, comma separated. |
| `ORIGIN_DOMAIN` | empty | Keep empty on localhost, or the browser rejects the session cookie. |
| `BLOB_READ_WRITE_TOKEN` | empty | Keep empty. Cover images are then saved to `apps/api/.uploads` and served by the API. |
| `UPLOADS_DIR` | not set | Optional. Changes the folder for local uploads. |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | empty | Optional. Use test keys only, when working on payments. |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | empty | Not used locally, because development never sends email. |
| `NODE_ENV` | not set | Defaults to `development`. Do not set it to `production` locally. |

If you change the API port, change `PORT`, `CALLBACK_URL` and `VITE_API_URL` together.

### Web app (`apps/web/.env`)

| Variable | Local value | Notes |
| --- | --- | --- |
| `VITE_API_URL` | `http://localhost:5050` | Required. No trailing slash. |
| `VITE_RAZORPAY_KEY_ID` | empty | Optional. A Razorpay test key ID, when working on payments. |
| `VITE_GEOAPIFY_API_KEY` | empty | Optional address autocomplete. Empty gives a plain text field. |

Every `VITE_` value is built into public JavaScript, so never put a secret in one.

## 4. Create the tables and load demo data

```bash
pnpm --filter karmacircle-api db:migrate
```

```bash
pnpm --filter karmacircle-api db:seed
```

The migration command applies the SQL files in `apps/api/migrations/` that the database does not have yet.
Run it again after pulling a change that adds one.

The seed writes demo individuals, organizations and events.
Running it again updates the same records.
It refuses a database that is not on your computer unless you pass `--allow-remote`.

The demo accounts share one password, written in [`seed-demo-data.ts`](../apps/api/scripts/seed-demo-data.ts).
For example, `contact@greenearth.example.com` is an organization and `aditi.rao@example.com` is an individual.
Because that password is public, keep demo data on local or throwaway databases.

Event dates are set relative to the day you run the seed.
When the demo events are all in the past, refresh only the events:

```bash
pnpm --filter karmacircle-api db:seed --events-only
```

### Optional: sample dashboard activity

This fills one published organization's dashboard with sample events, followers, views and contributions.
It also replaces that organization's logo, cover and contact details.
It writes only to a local database named `karmacircle_dev`.
Run it from `apps/api`:

```bash
DEMO_ORGANIZATION_HANDLE=green_earth_ngo pnpm exec tsx scripts/seed-organization-dashboard-demo.ts --confirm-demo-data
```

## 5. Run the web app and the API

```bash
pnpm dev
```

This runs the `dev` script of the web app and the API through Turborepo.
Stop both with `Ctrl-C`.
To run one at a time, use `pnpm --filter karmacircle-frontend dev` or `pnpm --filter karmacircle-api dev`.

## 6. Run the worker

The worker sends queued email and totals organization profile views per day.
The rest of the app works without it.
It is not part of `pnpm dev`, so start it in a second terminal.

```bash
cd apps/worker
```

```bash
DATABASE_URL="postgresql://localhost:5432/karmacircle_dev" go run .
```

The worker reads environment variables only and does not read any `.env` file.
With no `WORKER_WAKE_SECRET` it listens on your computer only.
Unless `APP_ENV` is `production`, it sends no email: it logs each email job and marks it done.
All settings are in the [worker README](../apps/worker/README.md#settings).

## 7. Check that it works

```bash
curl http://localhost:5050/health
```

The answer is `{"status":"ok","postgres":"connected"}`.

If the worker is running, this returns status `200`:

```bash
curl -i http://localhost:8080/healthz
```

Then open:

- `http://localhost:3000` for the web app.
- `http://localhost:5050/docs` for the interactive API documentation.

To follow a password reset without email, request a reset in the web app and then open `http://localhost:5050/__dev__/last-reset-url?email=` followed by the account's address.
This route exists only in development and answers only requests from your own computer.

To look at the job queue:

```bash
psql karmacircle_dev -c "select id, kind, status, attempts from jobs order by id desc limit 10"
```

## Everyday commands

| Command | What it does |
| --- | --- |
| `pnpm lint` | ESLint for the web app and the API |
| `pnpm type-check` | TypeScript checks for both |
| `pnpm build` | Production builds of both |
| `pnpm test` | API tests, web unit tests and browser tests |
| `pnpm --filter karmacircle-api db:generate` | Writes a migration after a schema change |

Turborepo replays the saved result of `lint`, `type-check` and `build` for an app whose files have not changed.
For `build`, the app's `.env` files count as its files too.
Tests always run again.

The Turborepo commands do not include the Go worker.
Check it from `apps/worker`:

```bash
go vet ./...
```

```bash
go build ./...
```

```bash
WORKER_TEST_DATABASE_URL="postgresql://localhost:5432/postgres" go test -race ./...
```

The worker's database tests create and drop their own databases ([worker tests](../apps/worker/README.md#tests)).

To change the database schema, follow [Changing the schema](./DatabaseHosting.md#changing-the-schema).

## Running tests

The tests need a running PostgreSQL server.
They create and empty their own databases, `karmacircle_test` and `karmacircle_e2e`, and never use `karmacircle_dev`.
Browser tests use ports `3001` and `5051`, so they do not collide with `pnpm dev`.

Install the browsers once:

```bash
pnpm --filter karmacircle-frontend exec playwright install
```

```bash
pnpm test
```

With the containerized database, give both test addresses:

```bash
TEST_DATABASE_URL="postgresql://karmacircle:karmacircle@localhost:5432/karmacircle_test" E2E_DATABASE_URL="postgresql://karmacircle:karmacircle@localhost:5432/karmacircle_e2e" pnpm test
```

See the [testing guide](./specs/testing.md) and the [API testing guide](../apps/api/docs/specs/testing.md) for coverage and for what CI runs.

## Stop or reset

Stop the web app, the API and the worker with `Ctrl-C`.

```bash
brew services stop postgresql@17
```

To erase your local data and start again, stop the apps, then drop and recreate the database and repeat step 4:

```bash
/opt/homebrew/opt/postgresql@17/bin/dropdb karmacircle_dev
```

```bash
/opt/homebrew/opt/postgresql@17/bin/createdb karmacircle_dev
```

## Common problems

- **`Invalid environment configuration` when the API starts.**
  A required variable is missing.
  Check that `apps/api/.env` exists and compare it with the example file.
- **Port 5000 is taken on macOS.**
  The AirPlay Receiver uses it, which is why the example file sets `PORT` to `5050`.
  Find what holds a port with `lsof -i :5000 -sTCP:LISTEN`.
- **Port 3000 is taken.**
  The web dev server does not pick another port, so stop the other process first.
- **Port 5432 is taken.**
  A local PostgreSQL and the containerized one use the same port, so run only one.
- **Google sign-in fails.**
  The example credentials are placeholders.
  Use your own Google Cloud OAuth credentials and register the exact `CALLBACK_URL`.
- **No email arrives.**
  This is expected, because local development never sends email.
- **An old checkout used MongoDB.**
  The API no longer uses it.
  Replace `MONGO_URI` with `DATABASE_URL` by copying the current example file.
