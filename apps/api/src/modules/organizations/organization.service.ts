import {
  AnyColumn,
  SQL,
  and,
  arrayContains,
  count,
  desc,
  eq,
  gt,
  gte,
  ilike,
  lt,
  or,
  sql,
} from "drizzle-orm";
import { DbExecutor, db } from "../../config/database";
import { createPeriodicPurge } from "../../db/cleanup";
import { withoutNulls } from "../../db/rows";
import { containsPattern } from "../../db/search";
import { DAILY_LIMITS, spendDailyBudget } from "../../middleware/budget";
import { users } from "../users/user.model";
import {
  IOrganization,
  MEMBER_ROLE,
  ORGANIZATION_STATUS,
  organizationAnalyticsEvents,
  organizationFollows,
  organizationViewDaily,
  organizations,
} from "./organization.model";
import { OrganizationDomain, OrganizationTag } from "./organization.taxonomy";
import { UpdateOrganizationInput } from "./organization.validation";

interface Page<T> {
  data: T[];
  total: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const ANALYTICS_RETENTION_MS = 365 * DAY_MS;
const DASHBOARD_LIST_SIZE = 8;

type OrganizationRow = typeof organizations.$inferSelect;

function toOrganization(row: OrganizationRow): IOrganization {
  const { city, state, address, mapIframe, sponsorshipEnabled, ...rest } = row;
  return {
    ...withoutNulls(rest),
    location: withoutNulls({ city, state, address, mapIframe }),
    sponsorship: { enabled: sponsorshipEnabled },
  };
}

/**
 * What an organization must fill in before anyone else can see it. Keeping
 * this as one list, rather than required columns, is what lets the setup form
 * save partial progress while the record stays in draft; the same list drives
 * the checklist the form renders.
 *
 * A logo is deliberately NOT on it: there is no upload endpoint yet, so
 * requiring one would gate every organization behind a field it has no way
 * to fill. The profile falls back to a monogram until then.
 */
export const REQUIRED_FIELDS = [
  "description",
  "tag",
  "domains",
  "teamSize",
  "city",
] as const;

export type RequiredField = (typeof REQUIRED_FIELDS)[number];

export function missingRequiredFields(
  organization: IOrganization,
): RequiredField[] {
  const missing: RequiredField[] = [];

  if (!organization.description?.trim()) missing.push("description");
  if (!organization.tag) missing.push("tag");
  if (!organization.domains.length) missing.push("domains");
  if (!organization.teamSize) missing.push("teamSize");
  if (!organization.location.city?.trim()) missing.push("city");

  return missing;
}

/**
 * The shape a visitor gets. Anything an organization would not want on a
 * public page (who owns the login, who its members are, its private phone) is
 * dropped here rather than at each call site, so a new public route can't leak
 * by forgetting to filter.
 */
export function toPublic(organization: IOrganization) {
  return {
    id: organization.id,
    handle: organization.handle,
    name: organization.name,
    tag: organization.tag,
    domains: organization.domains,
    description: organization.description,
    teamSize: organization.teamSize,
    location: {
      city: organization.location.city,
      state: organization.location.state,
      address: organization.location.address,
      mapIframe: organization.location.mapIframe,
    },
    website: organization.website,
    contactEmail: organization.contactEmail,
    logo: organization.logo,
    cover: organization.cover,
    gallery: organization.gallery,
    socialLinks: organization.socialLinks,
    leadership: organization.leadership,
    sponsorship: { enabled: organization.sponsorship.enabled },
    fundsRaised: organization.fundsRaised,
    fundsGoal: organization.fundsGoal,
    // Rupees, rounded down: paise is Razorpay's unit and has no business
    // reaching a screen. See the column's own comment on the model.
    raisedViaPlatform: Math.floor(organization.raisedViaPlatformPaise / 100),
    followers: organization.followers,
    verified: organization.verified,
    createdAt: organization.createdAt,
  };
}

/**
 * The owner's own view: everything public, plus the private fields and the
 * two derived values the setup form needs to render its checklist.
 */
export function toPrivate(organization: IOrganization) {
  const missingFields = missingRequiredFields(organization);

  return {
    ...toPublic(organization),
    ownerEmail: organization.ownerEmail,
    contactPhone: organization.contactPhone,
    members: organization.members,
    status: organization.status,
    missingFields,
    isLive: organization.status === ORGANIZATION_STATUS.Live,
  };
}

async function findOne(
  where: SQL | undefined,
  executor: DbExecutor = db,
): Promise<IOrganization | null> {
  const [row] = await executor
    .select()
    .from(organizations)
    .where(where)
    .orderBy(organizations.createdAt)
    .limit(1);
  return row ? toOrganization(row) : null;
}

export async function findByOwnerEmail(email: string) {
  return findOne(eq(organizations.ownerEmail, email));
}

/** Whatever its status: for the API's own use, never a public response. */
export async function findByHandle(handle: string, executor?: DbExecutor) {
  return findOne(eq(organizations.handle, handle), executor);
}

export async function findLiveByHandle(handle: string) {
  return findOne(
    and(
      eq(organizations.handle, handle),
      eq(organizations.status, ORGANIZATION_STATUS.Live),
    ),
  );
}

export async function createForOwner(
  input: { ownerEmail: string; handle: string; name: string },
  executor: DbExecutor = db,
): Promise<IOrganization> {
  const [row] = await executor
    .insert(organizations)
    .values({
      ...input,
      status: ORGANIZATION_STATUS.Draft,
      members: [
        {
          email: input.ownerEmail,
          role: MEMBER_ROLE.Owner,
          addedAt: new Date().toISOString(),
        },
      ],
    })
    .returning();
  return toOrganization(row);
}

/**
 * Reads the caller's organization, creating it first if the account has none
 * (an organization that signed in with Google, for one). Without this every
 * such account would hit its own setup form and get a 404 it could never
 * clear.
 */
export async function findOrCreateForOwner(owner: {
  email: string;
  userName: string;
  name?: string;
}) {
  const existing = await findByOwnerEmail(owner.email);
  if (existing) {
    return existing;
  }

  return createForOwner({
    ownerEmail: owner.email,
    handle: owner.userName,
    name: owner.name?.trim() || owner.userName,
  });
}

function toUpdate({ sponsorship, ...rest }: UpdateOrganizationInput) {
  return {
    ...rest,
    ...(sponsorship && { sponsorshipEnabled: sponsorship.enabled }),
  };
}

/**
 * Saves whatever the setup form sent, then re-checks the required list and
 * publishes the organization the moment it is complete. The transition is
 * one-way here: a live organization that later blanks a required field is
 * left live rather than being yanked out of the directory mid-edit, which
 * would break every link to it. (A deliberate unpublish is a separate,
 * not-yet-built action.)
 */
export async function updateForOwner(
  organization: IOrganization,
  data: UpdateOrganizationInput,
): Promise<IOrganization> {
  const values = toUpdate(data);
  const byId = eq(organizations.id, organization.id);

  return db.transaction(async (tx) => {
    // The update locks the row, so the publish check below sees this save and
    // no other half-finished one.
    const [row] = await tx
      .update(organizations)
      .set({ ...values, updatedAt: new Date() })
      .where(byId)
      .returning();
    const saved = toOrganization(row);

    if (
      saved.status !== ORGANIZATION_STATUS.Draft ||
      missingRequiredFields(saved).length > 0
    ) {
      return saved;
    }

    const [published] = await tx
      .update(organizations)
      .set({ status: ORGANIZATION_STATUS.Live })
      .where(byId)
      .returning();
    return toOrganization(published);
  });
}

export async function findLive(
  filters: {
    search?: string;
    tag?: OrganizationTag;
    domain?: OrganizationDomain;
  },
  pagination: { skip: number; limit: number },
): Promise<Page<IOrganization>> {
  const conditions: Array<SQL | undefined> = [
    eq(organizations.status, ORGANIZATION_STATUS.Live),
  ];

  if (filters.tag) {
    conditions.push(eq(organizations.tag, filters.tag));
  }
  if (filters.domain) {
    conditions.push(arrayContains(organizations.domains, [filters.domain]));
  }
  if (filters.search) {
    // Case-insensitive partial match rather than full-text search, so a
    // partial word ("kolk") still matches: the directory's search box filters
    // as you type, where whole-word search would look broken.
    const term = containsPattern(filters.search);
    conditions.push(
      or(
        ilike(organizations.name, term),
        ilike(organizations.description, term),
        ilike(organizations.city, term),
      ),
    );
  }
  const where = and(...conditions);

  const [rows, [{ total }]] = await Promise.all([
    db
      .select()
      .from(organizations)
      .where(where)
      // An organization that has opted into sponsorship surfaces first (it
      // feeds the directory's "Featured organizations" strip), then verified,
      // then newest. Sponsorship is a real opt-in (a dashboard toggle), not a
      // paid-placement auction, so this ordering has no fairness implications
      // to worry about yet. `id` settles ties, so a page boundary never
      // repeats or skips one.
      .orderBy(
        desc(organizations.sponsorshipEnabled),
        desc(organizations.verified),
        desc(organizations.createdAt),
        desc(organizations.id),
      )
      .offset(pagination.skip)
      .limit(pagination.limit),
    db.select({ total: count() }).from(organizations).where(where),
  ]);

  return { data: rows.map(toOrganization), total };
}

/** Adds a verified payment to the organization's counted total. */
export async function creditPlatformRaised(
  handle: string,
  amountPaise: number,
  executor: DbExecutor = db,
): Promise<void> {
  await executor
    .update(organizations)
    .set({
      raisedViaPlatformPaise: sql`${organizations.raisedViaPlatformPaise} + ${amountPaise}`,
    })
    .where(eq(organizations.handle, handle));
}

const followBetween = (handle: string, email: string) =>
  and(
    eq(organizationFollows.organizationHandle, handle),
    eq(organizationFollows.followerEmail, email),
  );

export async function isFollowing(handle: string, email: string) {
  const [row] = await db
    .select({ id: organizationFollows.id })
    .from(organizationFollows)
    .where(followBetween(handle, email))
    .limit(1);
  return row !== undefined;
}

/** Idempotent: a second follow changes nothing. */
export async function follow(handle: string, email: string): Promise<void> {
  await db.transaction(async (tx) => {
    const created = await tx
      .insert(organizationFollows)
      .values({ organizationHandle: handle, followerEmail: email })
      .onConflictDoNothing({
        target: [
          organizationFollows.organizationHandle,
          organizationFollows.followerEmail,
        ],
      })
      .returning({ id: organizationFollows.id });
    if (created.length === 0) return;

    await tx
      .update(organizations)
      .set({ followers: sql`${organizations.followers} + 1` })
      .where(eq(organizations.handle, handle));
  });
}

/** Idempotent: unfollowing an organization not followed changes nothing. */
export async function unfollow(handle: string, email: string): Promise<void> {
  await db.transaction(async (tx) => {
    const deleted = await tx
      .delete(organizationFollows)
      .where(followBetween(handle, email))
      .returning({ id: organizationFollows.id });
    if (deleted.length === 0) return;

    await tx
      .update(organizations)
      .set({ followers: sql`${organizations.followers} - 1` })
      .where(
        and(eq(organizations.handle, handle), gt(organizations.followers, 0)),
      );
  });
}

const purgeOldAnalytics = createPeriodicPurge(DAY_MS, () =>
  db
    .delete(organizationAnalyticsEvents)
    .where(
      lt(
        organizationAnalyticsEvents.occurredAt,
        new Date(Date.now() - ANALYTICS_RETENTION_MS),
      ),
    ),
);

export async function recordProfileView(handle: string): Promise<void> {
  // Anyone can call this, so what it can store in a day is bounded. Over the
  // cap the view is not counted and the caller is not told.
  if (
    !(await spendDailyBudget(db, "profile-views", DAILY_LIMITS.profileViews))
  ) {
    return;
  }
  await db
    .insert(organizationAnalyticsEvents)
    .values({ organizationHandle: handle, eventType: "profile_view" });
  await purgeOldAnalytics();
}

/** How many of the counted rows are seeded sample data. */
const countDemo = (isDemo: AnyColumn) =>
  sql<number>`count(*) filter (where ${isDemo})`.mapWith(Number);

/**
 * Profile views per UTC day from `since` on. Days before the newest day the
 * worker has rolled up (for any organization) come from the daily totals. That
 * day, which may be only partly counted, and every day after it are counted
 * live from the raw views, so a late or absent worker never leaves a gap.
 */
async function findViewsByDay(handle: string, since: Date) {
  const views = organizationAnalyticsEvents;
  const daily = organizationViewDaily;
  const utcDay = (moment: Date) => moment.toISOString().slice(0, 10);

  const [{ newest }] = await db
    .select({ newest: sql<string | null>`max(${daily.day})::text` })
    .from(daily);

  const rolledUp = newest
    ? await db
        .select({
          _id: daily.day,
          views: daily.views,
          demoViews: daily.demoViews,
        })
        .from(daily)
        .where(
          and(
            eq(daily.organizationHandle, handle),
            gte(daily.day, utcDay(since)),
            lt(daily.day, newest),
          ),
        )
        .orderBy(daily.day)
    : [];

  const newestStart = newest ? new Date(`${newest}T00:00:00Z`) : since;
  const liveFrom = newestStart > since ? newestStart : since;
  const day = sql<string>`to_char(${views.occurredAt} at time zone 'UTC', 'YYYY-MM-DD')`;
  const live = await db
    .select({
      _id: day,
      views: count(),
      demoViews: countDemo(views.isDemo),
    })
    .from(views)
    .where(
      and(
        eq(views.organizationHandle, handle),
        gte(views.occurredAt, liveFrom),
      ),
    )
    .groupBy(sql`1`)
    .orderBy(sql`1`);

  return [...rolledUp, ...live];
}

/** The follower and profile-view side of the owner dashboard. */
export async function findDashboardActivity(
  handle: string,
  ownerEmail: string,
  now: Date,
) {
  const daysAgo = (days: number) => new Date(now.getTime() - days * DAY_MS);
  const views = organizationAnalyticsEvents;
  const ownViews = eq(views.organizationHandle, handle);
  const ownFollows = eq(organizationFollows.organizationHandle, handle);

  const [
    [followTotals],
    [following],
    [viewTotals],
    viewsByDay,
    latestFollowers,
  ] = await Promise.all([
    db
      .select({
        followers: count(),
        demoFollowers: countDemo(organizationFollows.isDemo),
      })
      .from(organizationFollows)
      .where(ownFollows),
    db
      .select({ total: count() })
      .from(organizationFollows)
      .where(eq(organizationFollows.followerEmail, ownerEmail)),
    db
      .select({
        last7Days:
          sql<number>`count(*) filter (where ${gte(views.occurredAt, daysAgo(7))})`.mapWith(
            Number,
          ),
        last30Days:
          sql<number>`count(*) filter (where ${gte(views.occurredAt, daysAgo(30))})`.mapWith(
            Number,
          ),
        demoViews: countDemo(views.isDemo),
      })
      .from(views)
      .where(ownViews),
    findViewsByDay(handle, daysAgo(89)),
    db
      .select({
        name: users.name,
        userName: users.userName,
        followedAt: organizationFollows.createdAt,
        isDemo: organizationFollows.isDemo,
      })
      .from(organizationFollows)
      .leftJoin(users, eq(users.email, organizationFollows.followerEmail))
      .where(ownFollows)
      .orderBy(desc(organizationFollows.createdAt))
      .limit(DASHBOARD_LIST_SIZE),
  ]);

  return {
    followerCount: followTotals.followers,
    demoFollowerCount: followTotals.demoFollowers,
    followingCount: following.total,
    profileViews: {
      last7Days: viewTotals.last7Days,
      last30Days: viewTotals.last30Days,
    },
    demoViewCount: viewTotals.demoViews,
    viewsByDay,
    followers: latestFollowers.map(({ name, userName, ...follower }) => ({
      name: name || "KarmaCircle member",
      userName: userName ?? undefined,
      ...follower,
    })),
  };
}
