# KarmaCircle worker

A small Go service that runs background jobs from a PostgreSQL queue.
It sends the emails the API queues, with retries, and rolls organization profile views up by day.
How it works is described in [docs/specs/worker.md](../../docs/specs/worker.md).

## Run locally

The `jobs` and `organization_view_daily` tables come from the API's migrations, so run `npm run db:migrate` in `apps/api` first.

```bash
cd apps/worker
DATABASE_URL="postgresql://localhost:5432/karmacircle_dev" go run .
```

Outside production the worker never calls Resend; it logs each email job and marks it done.

Wake it by hand:

```bash
curl -X POST http://localhost:8080/wake
```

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
| `WORKER_WAKE_SECRET` | production | Bearer token for `POST /wake`. Without it the worker listens on this computer only. |

The API needs `WORKER_URL` and the same `WORKER_WAKE_SECRET` to wake the worker after it queues a job.

## Deploy on Render (later)

Deploy production only: free instance hours are shared across the workspace, and a development worker would send nothing.

- Create a free web service in the Singapore region, with root directory `apps/worker` and the Docker runtime.
  The worker belongs next to the database ([regions](../../docs/DatabaseHosting.md#region)).
- Set the variables above, with `APP_ENV=production`.
- Set the health check path to `/healthz`.
- The [wake workflow](../../.github/workflows/worker-wake.yml) calls `POST /wake` every hour as a safety net.
  Add the repository secrets `WORKER_URL` (the service address) and `WORKER_WAKE_SECRET` (the same value as the service's).
  Scheduled workflows run only from the default branch, so it starts once it is on `main`.
  GitHub may delay or skip scheduled runs, and disables them in a public repository with no activity for 60 days.

A call every few minutes would keep a scale-to-zero database such as Neon awake much of the time and use up its free compute hours.
