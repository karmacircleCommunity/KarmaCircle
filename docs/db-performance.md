# Database performance

What the API's read paths cost on a large PostgreSQL database, what migration `0005_read_path_indexes` changed, and what was left alone.

## How it was measured

- PostgreSQL 17.12 on an Apple silicon laptop, local, warm cache.
- Generated data: 3,000 organizations, 63,000 accounts, 100,000 events, about 505,000 registrations, 100,000 follows, 600,000 profile views and 20,000 orders.
- The SQL is collected by calling the real service functions, so it is what the routes send.
- Each statement runs once to warm the cache, then seven times with `EXPLAIN (ANALYZE, BUFFERS)`. The tables show the median time.
- The same recorded statements and parameters are replayed before and after the migration.
- A buffer is one 8 kB page that PostgreSQL had to look at. It is steadier than time and does not depend on the machine.

These are single-user timings on one laptop.
They compare query plans; they are not a load test and do not predict latency on a hosted database.

## Results

Measured on 2026-11-29.

| Read path | Time before | Time after | Buffers before | Buffers after |
| --- | --- | --- | --- | --- |
| Upcoming events, first page | 18.86 ms | 0.70 ms | 81,851 | 564 |
| Upcoming events, page 200 | 19.84 ms | 0.91 ms | 84,391 | 2,969 |
| Upcoming events, total | 3.92 ms | 0.95 ms | 5,589 | 52 |
| Upcoming events by kind, first page | 18.84 ms | 0.58 ms | 81,928 | 637 |
| Event search, common word, first page | 19.05 ms | 0.69 ms | 81,987 | 695 |
| Past events, first page | 3.01 ms | 0.13 ms | 19,455 | 144 |
| Past events, total | 12.92 ms | 3.54 ms | 10,279 | 211 |
| All events, total | 14.27 ms | 7.82 ms | 10,279 | 260 |
| Dashboard: latest rolled-up day | 10.89 ms | under 0.01 ms | 2,695 | 4 |
| Dashboard: view totals for a busy organization | 5.94 ms | 2.96 ms | 5,930 | 299 |

My Events, attendee lists, organization pages and the organization directory did not change, and each was already under 7 ms.

## What changed and why

### Upcoming lists walked past every finished event

"Upcoming" means `end_time >= now`, sorted by `start_time`.
PostgreSQL walked the sort index from the oldest event and fetched each row to check `end_time`, so it read about 81,000 finished events before the first upcoming one.

`events_listed_start_time_idx` carries `end_time` as its last column, so that check happens inside the index.
`now()` cannot appear in a partial index condition, which is why the column is in the key.

### Totals read whole rows to count them

`events_end_time_idx` now leaves drafts out (`WHERE status <> 'draft'`).
That matches the public lists, so their totals are counted from the index without touching the table.

### A first attempt made My Events 35 times slower

Adding `end_time` to the existing `events_start_time_idx` fixed the public lists, but "My Events, past" went from 1.5 ms and 1,627 buffers to 54 ms and 87,089.
The planner started walking all events newest first and probing for the person's registration, instead of starting from their few hundred registrations.

The new column therefore lives in a separate partial index.
Queries that start from registrations have no `status <> 'draft'` condition, so PostgreSQL cannot use that index for them, and their plans stay as they were.

### Dashboard

- `organization_view_daily_day_idx` answers `max(day)` with one index probe instead of a scan of the whole table.
- `organization_analytics_handle_occurred_at_idx` now includes `is_demo`, so the view totals are counted from the index alone.

## Cost

Each index adds work to every write and takes space.
On the generated data the new `events_listed_start_time_idx` is about 5.5 MB and `organization_view_daily_day_idx` about 3 MB.

The migration builds its indexes inside a transaction, which blocks writes to those tables while it runs.
At the current production size that is instant.
On a large live table, build them with `CREATE INDEX CONCURRENTLY` outside the migration instead.

## Left as it is

- **Rare search terms** take about 100 ms for the page and 90 ms for the total, because `ILIKE '%term%'` across name, city, host and tags reads every event.
  The fix is a trigram index (`pg_trgm`) on one combined search column, which changes the search query; it is not worth it at the current size.
- **Deep pages** still use `OFFSET`.
  Page 200 costs about 1 ms, so keyset pagination was not added.
- **Totals filtered by kind, mode or search** still read the matching rows.
- **My invitations** takes about 10 ms over two statements at this size.

## Run it again

From `apps/api`, against a local PostgreSQL.
The scripts refuse any database other than a local `karmacircle_perf`, and they empty it first.

```bash
npm run perf:seed -- --baseline
```

```bash
npm run perf:explain -- --record=/tmp/queries.json --out=/tmp/before.json
```

```bash
DATABASE_URL=postgresql://localhost:5432/karmacircle_perf npm run db:migrate
```

```bash
psql -d karmacircle_perf -c "vacuum (analyze)"
```

```bash
npm run perf:explain -- --replay=/tmp/queries.json --out=/tmp/after.json
```
