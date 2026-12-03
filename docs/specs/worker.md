# Background worker

`apps/worker` is a Go service (standard library plus pgx) that runs jobs from a PostgreSQL queue.
Setup and settings are in [apps/worker/README.md](../../apps/worker/README.md).

## Status

The worker, both tables and the API side are in the repository: the API queues event emails and the organization setup reminder, wakes the worker, and reads the daily view totals (see [the API's job spec](../../apps/api/docs/specs/jobs.md)).
The worker was checked by hand against a local database on 2026-11-29, with a local stand-in for Resend.
It has Go tests for the settings, the HTTP routes, email handling and the daily cap, the queue, retries and shutdown, and the view rollup ([how to run them](../../apps/worker/README.md#tests)).
`main` and `alert.go` have no tests of their own.
It runs on Render from `main` against the production database since 2026-11-30, and the dev environment has no worker.
Before that it ran against the dev database, where on 2026-11-29 a join on the dev site woke it and its jobs were processed within seconds.
It runs with `APP_ENV=development`, so it sends no email yet, and sending through the real Resend service has not been tried.
In this mode email jobs are marked done, so they are not sent later.
The hourly wake call ([workflow](../../.github/workflows/worker-wake.yml)) runs from `main`.

## Tables

The API's Drizzle schema owns both tables.

`jobs`:

| Column | Type | Notes |
| --- | --- | --- |
| `id` | bigint identity | primary key |
| `kind` | text | `email` or `analytics_rollup` |
| `payload` | jsonb | defaults to `{}` |
| `status` | text | `queued`, `done` or `dead`; defaults to `queued` |
| `attempts` | integer | defaults to 0 |
| `max_attempts` | integer | defaults to 5 |
| `run_at` | timestamptz | when the job is due; defaults to now |
| `last_error` | text | nullable |
| `dedupe_key` | text | nullable, unique |
| `created_at` | timestamptz | defaults to now |
| `finished_at` | timestamptz | nullable |

It needs a partial index on `(run_at, id)` where `status = 'queued'`.

`organization_view_daily` has `organization_handle` (references `organizations.handle`, cascading), `day` (UTC date), `views` and `demo_views`, with primary key `(organization_handle, day)`.

## How a job runs

1. The worker claims the oldest due job with one `UPDATE` over a `SELECT ... FOR UPDATE SKIP LOCKED`.
2. Claiming adds an attempt and moves `run_at` two minutes ahead. That is the lease: no transaction stays open during the send, and a job whose worker died becomes due again.
3. Success marks it `done`. A failure moves `run_at` forward by 30s, 2m, 8m, then 32m. The fifth failure, or a failure no retry can fix, marks it `dead`.
   With `SENTRY_DSN` set, a dead job is also reported to Sentry (one issue per job kind, without the payload), which emails an alert ([alert.go](../../apps/worker/alert.go)).
4. Done jobs are deleted after seven days and dead jobs after thirty. To run a dead job again, set `status` to `queued` and `attempts` to 0.
5. In production at most `EMAIL_DAILY_CAP` emails (default 80) are sent in one UTC day. A job that does not fit waits until just after midnight UTC without using an attempt; the first batch of a day always goes.

Two jobs run at once.
Requests to Resend are spaced at least 600ms apart.

`POST /wake` needs the bearer secret, compared in constant time, whenever `WORKER_WAKE_SECRET` is set, and refuses a request with a body.
Production mode requires the secret; without one the worker listens on `127.0.0.1` only.
`GET /healthz` answers `200` without querying the database.

The worker does not poll.
It drains the queue when it starts, when `POST /wake` is called, and when the next queued job falls due.

## Delivery guarantee

Jobs run at least once.
Each email job uses its id as Resend's `Idempotency-Key`, so a repeat within 24 hours does not send the batch again.
Resend accepts or rejects a batch as a whole: one invalid address makes the whole job dead.

## Job kinds

- `email`: `{"messages":[{"to","subject","html"}]}`, 1 to 100 rendered messages. The worker adds the sender. It sends only when `APP_ENV=production`.
- `analytics_rollup`: no payload. The worker queues one itself on start and on wake, at most one per ten minutes. It recounts profile views into `organization_view_daily` from the day before the newest row onwards.

Rows backdated further than that (for example by a reseed) are picked up only after `organization_view_daily` is emptied.

## What the API does

- Renders the HTML and inserts the `email` job in the same transaction as the change it reports (a transactional outbox), splitting lists longer than 100.
- Keeps the password reset email inline: the user is waiting for it, and the reset link should not sit in a table.
- After commit, calls `POST ${WORKER_URL}/wake` with `Authorization: Bearer ${WORKER_WAKE_SECRET}`, waits about 1.5 seconds at most and ignores errors.
- Reads `organization_view_daily` for days before the newest rolled-up day (across all organizations), and counts from that day onwards live from the raw events.
  The newest rolled-up day can be partial, so it is counted live too.
