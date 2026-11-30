# Backend setup

The API lives in `apps/api` and uses Express, TypeScript, Drizzle ORM and PostgreSQL 17.
Install, database and environment steps are in the [local development guide](../../../docs/LocalDevSetup.md), which is the one place they are kept.

## Set up

1. [Check the prerequisites and install dependencies](../../../docs/LocalDevSetup.md#0-prerequisites).
2. [Start PostgreSQL](../../../docs/LocalDevSetup.md#2-start-postgresql).
3. [Create `apps/api/.env`](../../../docs/LocalDevSetup.md#api-appsapienv).
4. [Create the tables and load demo data](../../../docs/LocalDevSetup.md#4-create-the-tables-and-load-demo-data).
5. Optionally [run the worker](../../../docs/LocalDevSetup.md#6-run-the-worker).

## Commands

Run these from the repository root.

Start the API with reload at `http://localhost:5050`:

```bash
pnpm --filter karmacircle-api dev
```

```bash
pnpm --filter karmacircle-api lint
```

```bash
pnpm --filter karmacircle-api type-check
```

```bash
pnpm --filter karmacircle-api build
```

Run the built API:

```bash
pnpm --filter karmacircle-api start
```

Run the Jest and Supertest suite:

```bash
pnpm --filter karmacircle-api test
```

The suite uses a local database named `karmacircle_test`, which it creates and empties itself.

## Database

| Command | What it does |
| --- | --- |
| `pnpm --filter karmacircle-api db:generate` | Writes a SQL migration from the Drizzle schema |
| `pnpm --filter karmacircle-api db:migrate` | Applies pending migrations to `DATABASE_URL` |
| `pnpm --filter karmacircle-api db:seed` | Loads demo data into a local database |

Nothing migrates the database when the API starts.
Deploys run the migrations first ([database hosting](../../../docs/DatabaseHosting.md#on-deploy)).
The performance scripts, `perf:seed` and `perf:explain`, are described in [Database performance](../../../docs/db-performance.md#run-it-again).

Interactive API documentation is at `http://localhost:5050/docs` while the API is running.

## Code conventions

Use the existing route, service, schema and test patterns.
Document API changes in the [backend specs](./specs/README.md) and the [API contract](./specs/api-contract.md), and update the frontend integration docs when a request or response shape changes.
Run the relevant checks before opening a pull request.
