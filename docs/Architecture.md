# How KarmaCircle works

The whole system on one page: the parts, the decisions behind them, and where each one stops.
Details live in the specs for the [web app](./specs/README.md), the [API](../apps/api/docs/specs/README.md) and the [worker](./specs/worker.md).

## The parts

```mermaid
flowchart LR
    browser["Browser<br/>React 19 + Vite"]
    subgraph singapore["Singapore"]
        api["API<br/>Express + TypeScript<br/>Vercel functions"]
        db[("PostgreSQL 17<br/>Neon")]
        worker["Worker<br/>Go<br/>Render"]
    end
    blob["Vercel Blob<br/>cover images"]
    resend["Resend<br/>email"]

    browser -->|"REST, cookie session"| api
    browser -->|"upload with a short-lived ticket"| blob
    api -->|"pooled connection"| db
    api -.->|"POST /wake after commit"| worker
    worker -->|"claim jobs, roll up views"| db
    worker -->|"send when APP_ENV is production"| resend
    api -->|"password reset only"| resend
```

| Part | Code | Job |
| --- | --- | --- |
| Web | [`apps/web`](../apps/web) | Directory, events, organization profiles and the owner dashboard |
| API | [`apps/api`](../apps/api) | Rules, authorization and every database write apart from the worker's own |
| Worker | [`apps/worker`](../apps/worker) | Sends queued email and totals profile views per day |

As of 2026-11-30 production runs from `main`: the web app and API on Vercel, PostgreSQL on Neon and the worker on Render.
The production worker runs with `APP_ENV=development`, so queued email is not sent yet.
The dev environment has no worker.

## Decisions

### PostgreSQL instead of MongoDB

The data is relational: an organization owns events, events have registrations and invitations, and capacity must never be exceeded.
Foreign keys, unique constraints and check constraints now hold rules that the application used to check by hand.
The schema is defined with Drizzle, and the generated SQL migrations in `apps/api/migrations/` are applied before each API deploy, never on boot.

### Capacity is settled by a row lock

Join, leave, approve, decline, check-in and invite lock the event row (`SELECT ... FOR UPDATE`) inside a transaction.
Two people taking the last place are served one after the other, so the second sees the event as full.
The cost is that changes to one event are serialized, which is fine at this scale.

A payment is verified and credited in one transaction, so a repeated confirmation cannot credit twice.

### Email goes through a transactional outbox

The email job is inserted into the `jobs` table in the same transaction as the change it reports.
Either both are saved or neither is, so a crash cannot save a registration and lose its email, or send an email for a change that rolled back.
The daily email budgets are the deliberate exception: mail over the limit is not queued ([limits](../apps/api/docs/specs/architecture.md#limits-against-abuse)).
After the commit the API pokes the worker and waits about 1.5 seconds at most; a missed poke only delays the email.

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as API
    participant D as PostgreSQL
    participant W as Worker
    participant R as Resend
    B->>A: Join event
    A->>D: begin, lock event, save registration, insert job, commit
    A-)W: POST /wake
    A-->>B: joined
    W->>D: claim job (FOR UPDATE SKIP LOCKED)
    W->>R: send, job id as idempotency key
    W->>D: mark done, or schedule a retry
```

### A queue in the database, not a broker

One table and `FOR UPDATE SKIP LOCKED` give a queue that several workers can share, with no extra service to run or pay for.
A claim moves the job two minutes ahead instead of holding a transaction open, so a worker that dies releases it.
Failures retry after 30 seconds, 2, 8 and 32 minutes, and the fifth marks the job dead.
Delivery is at least once.

The worker never polls.
It drains the queue when it starts, when it is woken and when a retry falls due, which lets both the free database and the free worker sleep.

### Dashboard totals are rolled up, with no gap

The worker totals profile views per day.
The API reads those totals up to the newest rolled-up day and counts that day onwards from the raw events, so a late or sleeping worker never leaves a hole.

### Indexes are measured

Query plans were compared on 100,000 events and 500,000 registrations.
The upcoming events list went from about 19 ms to under 1 ms, and a first attempt that slowed another page 35 times was caught and replaced.
See [Database performance](./db-performance.md).

## Staying inside free tiers

- The API and database run in Singapore, next to each other and close to users in India.
- Rate limits and daily email budgets bound what a public sign-up form can spend ([limits](../apps/api/docs/specs/architecture.md#limits-against-abuse)).
- Only pushes and manual runs on `main` and `dev` reach deploy secrets ([security](./specs/security.md)).

## Known limits

- The free database and worker sleep, so the first request after a quiet spell is slow.
- Sign-up does not verify the email address.
- Event search is an unindexed scan, and lists page by offset ([details](./db-performance.md#left-as-it-is)).
- Email is capped at the provider's free daily allowance.
- The production API runs on Node.js 26, because `apps/api/package.json` asks only for 18 or newer, while CI tests on Node.js 22.
