# KarmaCircle worker

A small Go service that runs background jobs from a PostgreSQL queue.
It sends the emails the API queues, with retries, and totals organization profile views per day.
It uses the standard library and [pgx](https://github.com/jackc/pgx).
How it works is described in [docs/specs/worker.md](../../docs/specs/worker.md).

## Run locally

You need Go 1.26.11 or newer (the version in `go.mod`) and the local database.
The `jobs` and `organization_view_daily` tables come from the API's migrations, so complete [steps 2 to 4 of the local setup](../../docs/LocalDevSetup.md#2-start-postgresql) first.

From `apps/worker`:

```bash
DATABASE_URL="postgresql://localhost:5432/karmacircle_dev" go run .
```

With the containerized database, use the connection string from the [Docker setup](../../docs/DockerSetup.md#postgresql-in-a-container).

Outside production the worker never calls Resend.
It logs each email job and marks it done.

Check that it is up:

```bash
curl -i http://localhost:8080/healthz
```

Wake it by hand:

```bash
curl -i -X POST http://localhost:8080/wake
```

The API wakes it by itself when `WORKER_URL` is set in `apps/api/.env`, as it is in the example file.

## Check the code

```bash
go vet ./...
```

```bash
go build ./...
```

## Tests

From `apps/worker`, with a local PostgreSQL running:

```bash
WORKER_TEST_DATABASE_URL="postgresql://localhost:5432/postgres" go test -race ./...
```

The address names any database on the local server, and its user must be able to create databases.
Each database test creates its own from the [API's migrations](../api/migrations) and drops it afterwards.
The tests refuse any server that is not on this computer.
Without the variable the database tests are skipped, and in CI that is a failure.
No test calls Resend: a stand-in answers through the mailer's HTTP client.

CI checks formatting, vets, builds and tests the worker in the `validate` job.
Superseded: this section said that the worker had no automated tests and that CI did not build it.

## Settings

The worker reads environment variables only, with no `.env` file.

| Variable | Needed | Meaning |
| --- | --- | --- |
| `DATABASE_URL` | always | The same database as the API. |
| `PORT` | no | Defaults to `8080`. |
| `APP_ENV` | no | Real email is sent only when this is `production`. |
| `RESEND_API_KEY` | production | Resend key. |
| `RESEND_FROM_EMAIL` | no | Sender. Defaults to Resend's onboarding sender. |
| `EMAIL_DAILY_CAP` | no | Most emails sent in one UTC day. Defaults to 80, under Resend's free limit of 100. Further jobs wait for the next day. |
| `SENTRY_DSN` | no | Turns on error reporting: every dead job is sent to Sentry, which emails an alert. The report carries the job id and kind, never the payload. |
| `WORKER_WAKE_SECRET` | production, and any shared host | Bearer token for `POST /wake`. Without it the worker listens on its own computer only. |

The API needs `WORKER_URL` and the same `WORKER_WAKE_SECRET` to wake the worker after it queues a job.

## Deployment

As of 2026-11-30 the worker runs on Render, built from `main`, against the production database.
It runs with `APP_ENV=development`, so no queued email is sent yet.
Email jobs processed in this mode are marked done and are not sent later.
The dev environment has no worker.

To set up the service:

- Create a free web service in the Singapore region, with root directory `apps/worker` and the Docker runtime.
  The worker belongs next to the database ([regions](../../docs/DatabaseHosting.md#region)).
- Set `DATABASE_URL` and `WORKER_WAKE_SECRET`.
- Set the health check path to `/healthz`.
- The [wake workflow](../../.github/workflows/worker-wake.yml) calls `POST /wake` every hour as a safety net.
  It needs the repository secrets `WORKER_URL` (the service address) and `WORKER_WAKE_SECRET` (the same value as the service's).
  Scheduled workflows run only from the default branch, and GitHub may delay or skip them.
  GitHub also disables them in a public repository with no activity for 60 days.

To start sending email, set `APP_ENV=production` and `RESEND_API_KEY`, and set `RESEND_FROM_EMAIL` to your own sender.

Deploy one worker, for production: free instance hours are shared across the Render workspace.
A call every few minutes would keep a scale-to-zero database such as Neon awake much of the time and use up its free compute hours.
