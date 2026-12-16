import { asyncHandler } from "../../../middleware/asyncHandler.js";
import {
  sendError,
  sendSuccess,
} from "../../../utils/response/ApiResponse.js";

import { revokeSessionByRefreshToken } from "../session.service.js";
import { verifyRefreshToken } from "../../../utils/authentication/token.util.js";

export const logoutCustomer = asyncHandler(async (req, res) => {
  const { refreshToken } = req.body ?? {};

  if (!refreshToken) {
    return sendError(res, "Refresh token required", 400);
  }

  let decoded;
  try {
    decoded = verifyRefreshToken(refreshToken);
  } catch {
    return sendError(res, "Invalid refresh token", 401);
  }
  const revoked = await revokeSessionByRefreshToken(decoded.id, refreshToken);
  if (!revoked) return sendError(res, "Invalid refresh token", 401);

  return sendSuccess(res, "Logout successful");
});
