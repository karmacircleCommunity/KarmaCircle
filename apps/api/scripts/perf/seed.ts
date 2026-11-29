/**
 * Fills a local `karmacircle_perf` database with enough rows for query plans to
 * mean something. Everything is generated inside PostgreSQL, so it takes well
 * under a minute, and a fixed random seed gives the same shape every run.
 *
 * From apps/api:
 *   npm run perf:seed                    all migrations, then fresh data
 *   npm run perf:seed -- --baseline      only migrations 0000 to 0004
 *
 * It creates the database if it is missing and empties it first.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";
import { PERF_DATABASE_URL, assertPerfDatabase } from "./database";

/** The schema before the indexing work (docs/db-performance.md). */
const BASELINE_MIGRATIONS = 5;

const SIZES = {
  organizations: 3000,
  people: 60000,
  events: 100000,
  registrations: 500000,
  follows: 100000,
  views: 600000,
  orders: 20000,
};

const WORDS =
  "river beach forest lake garden school shelter clinic library village harbour market temple station meadow valley orchard kitchen workshop festival cleanup planting reading health blood food winter monsoon heritage animal rescue repair coding music art".split(
    " ",
  );
const CITIES =
  "Pune Mumbai Delhi Kolkata Chennai Guwahati Bengaluru Hyderabad Jaipur Lucknow Surat Indore Bhopal Patna Kochi Nagpur Shillong Ranchi Mysuru Panaji".split(
    " ",
  );

const array = (values: string[]) =>
  `array[${values.map((value) => `'${value}'`).join(",")}]`;

/** A random element of a SQL array. */
const pick = (values: string[]) =>
  `(${array(values)})[1 + floor(random() * ${values.length})::int]`;

const word = pick(WORDS);
const city = pick(CITIES);

const STATEMENTS: [string, string][] = [
  ["random seed", "select setseed(0.42)"],
  [
    "empty",
    "truncate users, organizations, events, event_registrations, event_invites, organization_follows, organization_analytics_events, organization_view_daily, payment_orders, products, problem_reports, rate_limits, jobs restart identity cascade",
  ],
  [
    "accounts",
    `insert into users (user_type, user_name, name, email, password, created_at)
     select case when n <= ${SIZES.organizations} then 'organization' else 'individual' end,
            'perf-' || n, 'Perf Person ' || n, 'perf-' || n || '@perf.example.com',
            'not-a-password-hash', now() - random() * interval '900 days'
     from generate_series(1, ${SIZES.organizations + SIZES.people}) n`,
  ],
  [
    "organizations",
    `insert into organizations (handle, name, owner_email, tag, domains, description, team_size, city, sponsorship_enabled, verified, status, created_at)
     select 'perf-' || n,
            initcap(${word}) || ' ' || initcap(${word}) || ' Collective ' || n,
            'perf-' || n || '@perf.example.com',
            ${pick(["NGO", "Charity", "Foundation", "Club", "Trust"])},
            array[${pick(["Environment", "Education", "Healthcare", "Shelter", "Livelihood", "Disaster relief"])}],
            'We run ' || ${word} || ' and ' || ${word} || ' drives with volunteers around the ' || ${word} || '.',
            1 + floor(random() * 50)::int, ${city},
            random() < 0.05, random() < 0.2,
            case when n > 1 and random() < 0.1 then 'draft' else 'live' end,
            now() - random() * interval '900 days'
     from generate_series(1, ${SIZES.organizations}) n`,
  ],
  [
    "events",
    // Organization 1 hosts 2000 of them. Starts run from two years ago to
    // about half a year ahead.
    `insert into events (uid, name, description, host_username, host_name, organizer_handle, mode, city, state, country, platform, platform_link, start_time, end_time, start_date, end_date, access, event_type, tags, status, capacity, created_at)
     select 'perf-event-' || n,
            initcap(${word}) || ' ' || ${word} || ' day ' || n,
            'A volunteer day about ' || ${word} || ' and ' || ${word} || '.',
            'perf-' || host, 'Perf Collective ' || host, 'perf-' || host,
            ${pick(["Online", "Offline", "Offline", "Hybrid"])}, ${city}, 'State', 'India', 'Zoom', 'https://example.com/join',
            start_time, start_time + (2 + floor(random() * 6)) * interval '1 hour', start_time, start_time,
            ${pick(["open", "open", "open", "approval", "invite"])},
            ${pick(["volunteering", "fundraiser", "workshop", "awareness", "meetup", "cultural", "other"])},
            array[${word}, ${word}],
            case when roll < 0.05 then 'draft' when roll < 0.10 then 'cancelled' else 'published' end,
            case when random() < 0.3 then 20 + floor(random() * 200)::int end,
            start_time - (1 + random() * 60) * interval '1 day'
     from (
       select n,
              case when n <= 2000 then 1 else 2 + floor(random() * ${SIZES.organizations - 1})::int end as host,
              date_trunc('minute', now() + (random() * 900 - 730) * interval '1 day') as start_time,
              random() as roll
       from generate_series(1, ${SIZES.events}) n
     ) as rows`,
  ],
  [
    "lookups",
    `create temp table person as select id, email, name, row_number() over (order by email) as n from users where user_type = 'individual';
     create temp table drive as select uid, start_time, row_number() over (order by uid) as n from events;
     create unique index on person (n);
     create unique index on drive (n)`,
  ],
  [
    "registrations",
    `insert into event_registrations (event_uid, user_id, attendee_email, attendee_name, status, checked_in_at, created_at)
     select drive.uid, person.id, person.email, person.name,
            case when roll < 0.80 then 'going' when roll < 0.88 then 'pending' when roll < 0.96 then 'waitlisted' else 'declined' end,
            case when roll < 0.3 and drive.start_time < now() then drive.start_time end,
            drive.start_time - random() * interval '30 days'
     from (
       select 1 + floor(random() * ${SIZES.events})::int as event_n,
              1 + floor(random() * ${SIZES.people})::int as person_n,
              random() as roll
       from generate_series(1, ${SIZES.registrations})
     ) as rows
     join drive on drive.n = rows.event_n
     join person on person.n = rows.person_n
     on conflict (event_uid, user_id) do nothing`,
  ],
  [
    "one large event",
    // Event 1: 5000 registrations, for the attendee list.
    `update events set start_time = now() + interval '20 days', end_time = now() + interval '20 days 3 hours', status = 'published', capacity = 4000 where uid = 'perf-event-1';
     insert into event_registrations (event_uid, user_id, attendee_email, attendee_name, status, created_at)
     select 'perf-event-1', id, email, name,
            case when n <= 4000 then 'going' when n <= 4300 then 'pending' when n <= 4900 then 'waitlisted' else 'declined' end,
            now() - interval '30 days' + n * interval '1 minute'
     from person where n <= 5000
     on conflict (event_uid, user_id) do nothing`,
  ],
  [
    "one busy person",
    // Person 60000: 400 registrations, for My Events and invitations.
    `insert into event_registrations (event_uid, user_id, attendee_email, attendee_name, created_at)
     select drive.uid, person.id, person.email, person.name, drive.start_time - interval '3 days'
     from person join drive on drive.n % 250 = 0
     where person.n = ${SIZES.people}
     on conflict (event_uid, user_id) do nothing;
     insert into event_invites (event_uid, email, invited_by)
     select drive.uid, person.email, 'perf-1@perf.example.com'
     from person join drive on drive.n % 97 = 0
     where person.n = ${SIZES.people}
     on conflict (event_uid, email) do nothing`,
  ],
  [
    "invitations",
    `insert into event_invites (event_uid, email, invited_by)
     select drive.uid, person.email, 'perf-1@perf.example.com'
     from (
       select 1 + floor(random() * ${SIZES.events})::int as event_n,
              1 + floor(random() * ${SIZES.people})::int as person_n
       from generate_series(1, 20000)
     ) as rows
     join drive on drive.n = rows.event_n
     join person on person.n = rows.person_n
     on conflict (event_uid, email) do nothing`,
  ],
  [
    "counts",
    `update events set registration_count = counted.total
     from (select event_uid, count(*) as total from event_registrations where status = 'going' group by 1) as counted
     where events.uid = counted.event_uid`,
  ],
  [
    "follows",
    `insert into organization_follows (organization_handle, follower_email, created_at)
     select 'perf-' || case when roll < 0.05 then 1 else 1 + floor(random() * ${SIZES.organizations})::int end,
            person.email, now() - random() * interval '365 days'
     from (
       select 1 + floor(random() * ${SIZES.people})::int as person_n, random() as roll
       from generate_series(1, ${SIZES.follows})
     ) as rows
     join person on person.n = rows.person_n
     on conflict (organization_handle, follower_email) do nothing`,
  ],
  [
    "profile views",
    // Organization 1 gets a tenth of them.
    `insert into organization_analytics_events (organization_handle, event_type, occurred_at)
     select 'perf-' || case when random() < 0.1 then 1 else 1 + floor(random() * ${SIZES.organizations})::int end,
            'profile_view', now() - random() * interval '360 days'
     from generate_series(1, ${SIZES.views})`,
  ],
  [
    "daily totals",
    // What the worker would have rolled up, up to two days ago.
    `insert into organization_view_daily (organization_handle, day, views, demo_views)
     select organization_handle, (occurred_at at time zone 'UTC')::date, count(*), 0
     from organization_analytics_events
     where occurred_at < date_trunc('day', now() at time zone 'UTC') at time zone 'UTC' - interval '1 day'
     group by 1, 2`,
  ],
  [
    "payments",
    `insert into payment_orders (organization_handle, amount_paise, razorpay_order_id, status, created_at)
     select 'perf-' || case when n % 10 = 0 then 1 else 1 + floor(random() * ${SIZES.organizations})::int end,
            100 + floor(random() * 100000)::int, 'perf_order_' || n,
            case when random() < 0.7 then 'paid' else 'created' end,
            now() - random() * interval '365 days'
     from generate_series(1, ${SIZES.orders}) n`,
  ],
  // Fresh statistics and visibility map, so plans are the ones a settled
  // database would choose.
  ["analyze", "vacuum (analyze)"],
];

async function createIfMissing(url: string) {
  const server = new URL(url);
  server.pathname = "/postgres";
  const client = new Client({ connectionString: server.toString() });
  await client.connect();
  try {
    const found = await client.query(
      "select 1 from pg_database where datname = 'karmacircle_perf'",
    );
    if (found.rowCount === 0) {
      await client.query("create database karmacircle_perf");
    }
  } finally {
    await client.end();
  }
}

/** All migrations, or a copy of the folder cut off at the baseline. */
function migrationsFolder(baseline: boolean) {
  const folder = path.resolve(__dirname, "../../migrations");
  if (!baseline) return folder;

  const copy = fs.mkdtempSync(path.join(os.tmpdir(), "karmacircle-baseline-"));
  fs.cpSync(folder, copy, { recursive: true });
  const journalPath = path.join(copy, "meta/_journal.json");
  const journal = JSON.parse(fs.readFileSync(journalPath, "utf8"));
  journal.entries = journal.entries.slice(0, BASELINE_MIGRATIONS);
  fs.writeFileSync(journalPath, JSON.stringify(journal));
  return copy;
}

async function main() {
  assertPerfDatabase(PERF_DATABASE_URL);
  const baseline = process.argv.includes("--baseline");
  await createIfMissing(PERF_DATABASE_URL);

  const client = new Client({ connectionString: PERF_DATABASE_URL });
  await client.connect();
  try {
    if (baseline) {
      // Migrations only ever add, so going back means starting over.
      await client.query(
        "drop schema if exists drizzle cascade; drop schema public cascade; create schema public",
      );
    }
    await migrate(drizzle(client), {
      migrationsFolder: migrationsFolder(baseline),
    });

    for (const [label, statement] of STATEMENTS) {
      const started = Date.now();
      await client.query(statement);
      console.log(`${label}: ${Date.now() - started} ms`);
    }

    const { rows } = await client.query(
      `select relname as table, n_live_tup::int as rows
       from pg_stat_user_tables where schemaname = 'public' order by 2 desc`,
    );
    console.table(rows);
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
