# Job queue

The API and the Go worker (`apps/worker`) share one PostgreSQL table, `jobs`.
The worker's side is described in [docs/specs/worker.md](../../../../docs/specs/worker.md); this file is the API's side.
The schema is owned here: `src/modules/jobs/job.model.ts` for `jobs`, `organization.model.ts` for `organization_view_daily`.

## `jobs`

`id` (bigint identity), `kind` (`email` or `analytics_rollup`), `payload` (jsonb, default `{}`), `status` (`queued`, `done` or `dead`), `attempts`, `max_attempts` (default 5), `run_at`, `last_error`, `dedupe_key` (unique, optional), `created_at`, `finished_at`.
A partial index on `(run_at, id)` covers queued rows.

## What the API queues

Only `email` jobs.
The API never inserts `analytics_rollup`; the worker queues that itself.

```json
{ "messages": [{ "to": "...", "subject": "...", "html": "..." }] }
```

- 1 to 100 rendered messages per row; `enqueueEmail(tx, messages)` splits a longer list.
- No `from` field: the worker adds the sender.
- HTML is rendered in `src/config/mailer.ts`.
- The insert is part of the transaction that makes the change it reports (a transactional outbox).
  If it fails, the change fails too.
- Jobs are queued in every environment.
  The worker sends real email only in production.

Queued today: the event emails ([events.md](./events.md#emails)) and the setup reminder to a new organization ([auth.md](./auth.md)).
The password reset email is the exception: it is sent inside the request, so its link never sits in a table.

Daily caps drop what is over them before it is queued, so an email can be missing on purpose ([limits](./architecture.md#limits-against-abuse)).
The worker has its own daily sending cap and delays whole jobs that do not fit.

## Waking the worker

After the commit, if `WORKER_URL` is set, `wakeWorker()` sends `POST ${WORKER_URL}/wake` with `Authorization: Bearer ${WORKER_WAKE_SECRET}` (the header is left out when the secret is empty).
It waits at most 1.5 seconds and ignores every error.
The job is already saved, so a missing worker only delays the email.

## `organization_view_daily`

Written only by the worker, read by the owner dashboard.
The dashboard takes the newest rolled-up day across all organizations, reads daily rows for days before it, and counts from that day onwards (inclusive, as it may be partial) live from `organization_analytics_events`.
A late or absent worker therefore leaves no gap.
