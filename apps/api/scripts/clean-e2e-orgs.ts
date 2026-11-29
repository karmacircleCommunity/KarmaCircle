/**
 * Removes organizations (and their logins) left behind by
 * `apps/web/e2e/organizations/organization-setup.spec.ts` when it runs
 * against a real dev database instead of the isolated in-memory e2e
 * server (`E2E_API_URL` pointed at `apps/api` directly, or the spec run
 * outside its normal harness). That test generates a fresh org per run
 * named `Riverbank Relief <SUFFIX>`, where `<SUFFIX>` is a run's
 * `Date.now()` timestamp with each digit mapped through `"ABCDEFGHIJ"`
 * (see the spec's own `suffix` constant) — a distinctive, unmistakably
 * test-generated pattern, not a real organization name.
 *
 * Read-only by default: prints what it *would* delete. Pass --force to
 * actually delete.
 *
 * Usage:
 *   npx tsx scripts/clean-e2e-orgs.ts            # dry run
 *   npx tsx scripts/clean-e2e-orgs.ts --force    # actually delete
 * A database on another computer needs --allow-remote.
 */
import "dotenv/config";
import { inArray, like } from "drizzle-orm";
import { closeDatabase, db } from "../src/config/database";
import { env } from "../src/config/env";
import { organizations } from "../src/modules/organizations/organization.model";
import { users } from "../src/modules/users/user.model";
import { assertLocalDatabase } from "./local-database-guard";

// Exactly the shape organization-setup.spec.ts's `suffix` constant
// produces: "Riverbank Relief " followed only by the ten letters that
// digit-to-letter mapping can ever emit.
const RIVERBANK_PATTERN = /^Riverbank Relief [A-J]+$/;

async function main() {
  assertLocalDatabase(env.DATABASE_URL);
  const force = process.argv.includes("--force");

  const candidates = await db
    .select({
      handle: organizations.handle,
      name: organizations.name,
      ownerEmail: organizations.ownerEmail,
    })
    .from(organizations)
    .where(like(organizations.name, "Riverbank Relief %"));
  const matches = candidates.filter((org) => RIVERBANK_PATTERN.test(org.name));

  if (matches.length === 0) {
    console.log("Nothing matches the e2e fixture pattern. Nothing to do.");
    return;
  }

  console.log(`Found ${matches.length} test-generated organization(s):`);
  for (const org of matches) {
    console.log(`  - ${org.name}  (handle: ${org.handle}, owner: ${org.ownerEmail})`);
  }

  if (!force) {
    console.log("\nDry run only — nothing deleted. Re-run with --force to delete these.");
    return;
  }

  const handles = matches.map((org) => org.handle);
  const ownerEmails = matches.map((org) => org.ownerEmail);

  await db.transaction(async (tx) => {
    const records = await tx
      .delete(organizations)
      .where(inArray(organizations.handle, handles))
      .returning({ id: organizations.id });
    const logins = await tx
      .delete(users)
      .where(inArray(users.email, ownerEmails))
      .returning({ id: users.id });
    console.log(
      `Deleted ${records.length} organization record(s) and ${logins.length} login(s).`,
    );
  });
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(closeDatabase);
