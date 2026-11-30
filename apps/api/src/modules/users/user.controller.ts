import { Response } from "express";
import { STATUS_CODE, STATUS_MESSAGE } from "../../constants/http-status";
import { AuthenticatedRequest } from "../../middleware/auth";
import { AppError } from "../../middleware/error-handler";
import * as userService from "./user.service";
import { CompleteProfileInput, UpdateProfileInput } from "./user.validation";

export async function updateProfile(req: AuthenticatedRequest, res: Response) {
  const email = req.auth.email;
  const data = req.body as UpdateProfileInput;

  const found = await userService.updateProfile(email, data);

  if (!found) {
    throw new AppError(STATUS_CODE.NOT_FOUND, STATUS_MESSAGE.USER_NOT_FOUND);
  }

  return res
    .status(STATUS_CODE.OK)
    .json({ message: STATUS_MESSAGE.PROFILE_UPDATE_SUCCESS });
}

/**
 * GET /user/profile — the authenticated caller's own profile record.
 * Wrapped as `{ user }` (not returned bare, unlike GET /organizations/dashboard's
 * `sanitize(user)`) because that's the shape Dashboard.tsx's SWR hook on
 * the frontend already reads (`profileData?.user`) — see api-contract.md's
 * former "GET /user/profile doesn't exist" entry.
 */
export async function profile(req: AuthenticatedRequest, res: Response) {
  const user = await userService.findByEmail(req.auth.email);

  if (!user) {
    throw new AppError(
      STATUS_CODE.NOT_FOUND,
      STATUS_MESSAGE.PROFILE_FETCH_FAILED,
    );
  }

  return res.status(STATUS_CODE.OK).json({ user: userService.sanitize(user) });
}

export async function completeProfile(
  req: AuthenticatedRequest,
  res: Response,
) {
  const email = req.auth.email;
  const data = req.body as CompleteProfileInput;

  const found = await userService.completeProfile(email, data);

  if (!found) {
    throw new AppError(STATUS_CODE.NOT_FOUND, STATUS_MESSAGE.USER_NOT_FOUND);
  }

  return res
    .status(STATUS_CODE.OK)
    .json({ message: STATUS_MESSAGE.PROFILE_COMPLETE_SUCCESS });
}
