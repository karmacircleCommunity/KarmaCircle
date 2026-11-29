import { Request, Response } from "express";
import { STATUS_CODE, STATUS_MESSAGE } from "../../constants/http-status";
import { AuthenticatedRequest } from "../../middleware/auth";
import { AppError } from "../../middleware/error-handler";
import { buildPaginationMeta, toSkipLimit } from "../../utils/pagination";
import * as userService from "../users/user.service";
import * as organizationService from "./organization.service";
import { findHostedSummary } from "../events/event.service";
import { findSupportSummary } from "../payments/payment.service";
import {
  ORGANIZATION_DOMAINS,
  ORGANIZATION_TAGS,
} from "./organization.taxonomy";
import {
  ListOrganizationsQuery,
  OrganizationHandleParam,
  UpdateOrganizationInput,
} from "./organization.validation";

export async function listOrganizations(req: Request, res: Response) {
  const { userName, search, tag, domain, page, limit } =
    req.query as unknown as ListOrganizationsQuery;

  // Unchanged legacy branch — an account lookup by username, still served
  // out of the users collection. See organization.validation.ts.
  if (userName) {
    const organization = await userService.findByUsername(userName);

    if (!organization) {
      throw new AppError(STATUS_CODE.NOT_FOUND, STATUS_MESSAGE.NOT_FOUND);
    }

    return res.status(STATUS_CODE.OK).json(organization);
  }

  const { data, total } = await organizationService.findLive(
    { search, tag, domain },
    toSkipLimit({ page, limit }),
  );

  return res.status(STATUS_CODE.OK).json({
    data: data.map(organizationService.toPublic),
    pagination: buildPaginationMeta({ page, limit, total }),
  });
}

export async function taxonomy(_req: Request, res: Response) {
  return res.status(STATUS_CODE.OK).json({
    tags: ORGANIZATION_TAGS,
    domains: ORGANIZATION_DOMAINS,
  });
}

/**
 * The organization's own record, private fields included. Backfills the
 * record for accounts that predate the organizations collection — see
 * organization.service.ts's findOrCreateForOwner.
 */
export async function getMine(req: AuthenticatedRequest, res: Response) {
  const user = await userService.findByEmail(req.auth.email);

  if (!user) {
    throw new AppError(STATUS_CODE.NOT_FOUND, STATUS_MESSAGE.USER_NOT_FOUND);
  }

  if (user.userType !== "organization") {
    throw new AppError(
      STATUS_CODE.FORBIDDEN,
      STATUS_MESSAGE.NOT_AN_ORGANIZATION,
    );
  }

  const organization = await organizationService.findOrCreateForOwner({
    email: user.email,
    userName: user.userName,
    name: user.name,
  });

  return res
    .status(STATUS_CODE.OK)
    .json(organizationService.toPrivate(organization));
}

export async function updateMine(req: AuthenticatedRequest, res: Response) {
  const user = await userService.findByEmail(req.auth.email);

  if (!user) {
    throw new AppError(STATUS_CODE.NOT_FOUND, STATUS_MESSAGE.USER_NOT_FOUND);
  }

  if (user.userType !== "organization") {
    throw new AppError(
      STATUS_CODE.FORBIDDEN,
      STATUS_MESSAGE.NOT_AN_ORGANIZATION,
    );
  }

  const organization = await organizationService.findOrCreateForOwner({
    email: user.email,
    userName: user.userName,
    name: user.name,
  });

  const updated = await organizationService.updateForOwner(
    organization,
    req.body as UpdateOrganizationInput,
  );

  return res.status(STATUS_CODE.OK).json({
    message: STATUS_MESSAGE.ORGANIZATION_UPDATE_SUCCESS,
    organization: organizationService.toPrivate(updated),
  });
}

/**
 * The public profile. Draft organizations 404 here exactly as an unknown
 * handle does — a visitor must not be able to tell the difference, or the
 * "hidden until complete" rule leaks the existence of every half-finished
 * signup.
 */
export async function getByHandle(req: Request, res: Response) {
  const { handle } = req.params as unknown as OrganizationHandleParam;
  const organization = await organizationService.findLiveByHandle(handle);

  if (!organization) {
    throw new AppError(
      STATUS_CODE.NOT_FOUND,
      STATUS_MESSAGE.ORGANIZATION_NOT_FOUND,
    );
  }

  return res
    .status(STATUS_CODE.OK)
    .json(organizationService.toPublic(organization));
}

export async function dashboard(req: AuthenticatedRequest, res: Response) {
  const email = req.auth.email;
  const user = await userService.findByEmail(email);

  if (!user) {
    throw new AppError(
      STATUS_CODE.NOT_FOUND,
      STATUS_MESSAGE.DASHBOARD_FETCH_FAILED,
    );
  }

  if (user.userType !== "organization") {
    throw new AppError(
      STATUS_CODE.FORBIDDEN,
      STATUS_MESSAGE.NOT_AN_ORGANIZATION,
    );
  }

  const organization = await organizationService.findOrCreateForOwner({
    email: user.email,
    userName: user.userName,
    name: user.name,
  });
  const [hosted, activity, support] = await Promise.all([
    findHostedSummary(organization.handle, 8),
    organizationService.findDashboardActivity(
      organization.handle,
      email,
      new Date(),
    ),
    findSupportSummary(organization.handle, 8),
  ]);

  return res.status(STATUS_CODE.OK).json({
    organization: organizationService.toPrivate(organization),
    profile: userService.sanitize(user),
    includesDemoData:
      hosted.demoTotal +
        activity.demoFollowerCount +
        support.demoCount +
        activity.demoViewCount >
      0,
    period: { days: 30 },
    metrics: {
      followers: activity.followerCount,
      following: activity.followingCount,
      hostedEvents: hosted.total,
      supporters: support.verifiedCount + support.demoCount,
      verifiedSupporters: support.verifiedCount,
      raisedViaPlatform: Math.floor(support.verifiedPaise / 100),
      demoSupporters: support.demoCount,
      demoRaisedViaPlatform: Math.floor(support.demoPaise / 100),
      profileViews: activity.profileViews,
      eventRegistrations: hosted.registrationTotal,
    },
    viewsByDay: activity.viewsByDay,
    events: hosted.events.map((event) => ({
      uid: event.uid,
      name: event.name,
      description: event.description,
      startTime: event.startTime,
      mode: event.mode,
      city: event.city,
      coverImage: event.coverImage,
      registrations: event.registrations,
      isDemo: event.isDemo,
    })),
    supporters: support.latest.map((order) => ({
      name: order.supporterName?.trim() || "Anonymous supporter",
      amount: Math.floor(order.amountPaise / 100),
      currency: order.currency,
      supportedAt: order.createdAt,
      isDemo: order.isDemo,
    })),
    followers: activity.followers,
  });
}

export async function trackProfileView(req: Request, res: Response) {
  const handle = String(req.params.handle);
  const organization = await organizationService.findLiveByHandle(handle);
  if (!organization) {
    throw new AppError(STATUS_CODE.NOT_FOUND, STATUS_MESSAGE.ORGANIZATION_NOT_FOUND);
  }
  await organizationService.recordProfileView(handle);
  return res.status(STATUS_CODE.NO_CONTENT).end();
}

export async function getFollowStatus(req: AuthenticatedRequest, res: Response) {
  const handle = String(req.params.handle);
  const following = await organizationService.isFollowing(handle, req.auth.email);
  return res.status(STATUS_CODE.OK).json({ following });
}

export async function followOrganization(req: AuthenticatedRequest, res: Response) {
  const handle = String(req.params.handle);
  const organization = await organizationService.findLiveByHandle(handle);
  if (!organization) {
    throw new AppError(STATUS_CODE.NOT_FOUND, STATUS_MESSAGE.ORGANIZATION_NOT_FOUND);
  }
  if (organization.ownerEmail === req.auth.email) {
    throw new AppError(STATUS_CODE.BAD_REQUEST, "You cannot follow your own organization.");
  }
  await organizationService.follow(handle, req.auth.email);
  return res.status(STATUS_CODE.OK).json({ following: true });
}

export async function unfollowOrganization(req: AuthenticatedRequest, res: Response) {
  const handle = String(req.params.handle);
  await organizationService.unfollow(handle, req.auth.email);
  return res.status(STATUS_CODE.OK).json({ following: false });
}
