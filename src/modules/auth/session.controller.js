import { asyncHandler } from "../../middleware/asyncHandler.js";
import ApiError from "../../utils/response/ApiError.js";
import { sendSuccess } from "../../utils/response/ApiResponse.js";
import { listUserSessions, revokeAllUserSessions, revokeUserSession } from "./session.service.js";

export const getSessions = asyncHandler(async (req, res) => {
  const sessions = await listUserSessions(req.user.id || req.user._id, req.sessionId);
  return sendSuccess(res, "Sessions fetched", { sessions });
});

export const logoutAllSessions = asyncHandler(async (req, res) => {
  await revokeAllUserSessions(req.user.id || req.user._id);
  res.clearCookie("refreshToken");
  res.clearCookie("accessToken");
  return sendSuccess(res, "Logged out from all devices");
});

export const revokeSession = asyncHandler(async (req, res) => {
  const revoked = await revokeUserSession(req.user.id || req.user._id, req.params.sessionId);
  if (!revoked) throw new ApiError(404, "Session not found");
  return sendSuccess(res, "Session revoked");
});
