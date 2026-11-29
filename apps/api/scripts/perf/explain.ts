/**
 * Runs the API's real read paths against `karmacircle_perf`, collects the SQL
 * they send, and times each statement with EXPLAIN (ANALYZE, BUFFERS).
 *
 * From apps/api, after `npm run perf:seed`:
 *   npm run perf:explain                          the SQL the code sends now
 *   npm run perf:explain -- --replay=<file>       recorded SQL instead
 *   npm run perf:explain -- --record=<file>       also write the SQL to a file
 *   npm run perf:explain -- --out=<file>          write timings and plans
 */
import "dotenv/config";
import fs from "node:fs";
import { PERF_DATABASE_URL, assertPerfDatabase } from "./database";

assertPerfDatabase(PERF_DATABASE_URL);
// Before anything imports the config, which reads it once.
process.env.DATABASE_URL = PERF_DATABASE_URL;

const RUNS = 7;

interface Statement {
  label: string;
  sql: string;
  params: unknown[];
}

const argument = (name: string) =>
  process.argv
    .find((value) => value.startsWith(`--${name}=`))
    ?.slice(name.length + 3);

/** Every statement the read paths below send, labelled by the path. */
async function collect(): Promise<Statement[]> {
  const { pool } = await import("../../src/config/database");
  const { scenarios } = await import("./scenarios");

  const statements: Statement[] = [];
  let label = "";
  let sequence = 0;
  const original = pool.query.bind(pool) as (...args: unknown[]) => unknown;
  pool.query = ((...args: unknown[]) => {
    const [config, values] = args as [string | { text: string }, unknown[]?];
    const text = typeof config === "string" ? config : config.text;
    if (label && /^\s*(select|with)\b/i.test(text)) {
      sequence += 1;
      statements.push({
        label: `${label} #${sequence}`,
        sql: text,
        params: values ?? [],
      });
    }
    return original(...args);
  }) as typeof pool.query;

  for (const [name, run] of await scenarios()) {
    label = name;
    sequence = 0;
    await run();
    label = "";
  }
  return statements;
}

interface Plan {
  "Execution Time": number;
  Plan: { "Shared Hit Blocks": number; "Shared Read Blocks": number };
}

async function main() {
  const replay = argument("replay");
  const statements: Statement[] = replay
    ? JSON.parse(fs.readFileSync(replay, "utf8"))
    : await collect();

  const record = argument("record");
  if (record) fs.writeFileSync(record, JSON.stringify(statements, null, 2));

  const { pool, closeDatabase } = await import("../../src/config/database");
  const results = [];
  for (const { label, sql, params } of statements) {
    const explain = async () => {
      const { rows } = await pool.query(
        `explain (analyze, buffers, format json) ${sql}`,
        params,
      );
      return rows[0]["QUERY PLAN"][0] as Plan;
    };
    await explain(); // warms the cache
    const plans: Plan[] = [];
    for (let run = 0; run < RUNS; run += 1) plans.push(await explain());
    plans.sort((a, b) => a["Execution Time"] - b["Execution Time"]);
    const median = plans[Math.floor(RUNS / 2)];

    const text = await pool.query(
      `explain (analyze, buffers, costs off) ${sql}`,
      params,
    );
    results.push({
      label,
      ms: median["Execution Time"],
      buffers:
        median.Plan["Shared Hit Blocks"] + median.Plan["Shared Read Blocks"],
      plan: text.rows.map((row) => row["QUERY PLAN"]).join("\n"),
      sql,
    });
  }

  console.table(
    results.map(({ label, ms, buffers }) => ({
      statement: label,
      ms: Number(ms.toFixed(2)),
      buffers,
    })),
  );
  const out = argument("out");
  if (out) fs.writeFileSync(out, JSON.stringify(results, null, 2));
  await closeDatabase();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
