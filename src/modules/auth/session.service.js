import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import ApiError from "../../utils/response/ApiError.js";
import { generateAccessToken, generateRefreshToken, verifyRefreshToken } from "../../utils/authentication/token.util.js";
import { getJwtConfig } from "../../utils/authentication/jwtConfig.js";
import User from "../user/user.model.js";
import UserSession from "./userSession.model.js";
import UserSessionAudit from "./userSessionAudit.model.js";
import { getUserActorAssignment } from "../user/userActorAssignment.service.js";

const hashToken = (token) => createHmac("sha256", getJwtConfig().refreshSecret).update(token).digest("hex");
const hashMatches = (stored, token) => {
  const actual = Buffer.from(hashToken(token), "hex");
  const expected = Buffer.from(stored || "", "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
};
const cleanUserAgent = (value) => typeof value === "string" ? value.replace(/[\r\n\0]/g, " ").slice(0, 256) : null;
const MAX_SESSION_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export const createUserSession = async (user, clientType, req) => {
  const config = getJwtConfig();
  const sessionId = randomUUID();
  const tokenFamilyId = randomUUID();
  const jti = randomUUID();
  const refreshToken = generateRefreshToken(user, { sessionId, tokenFamilyId, jti });
  const claims = verifyRefreshToken(refreshToken);
  const absoluteExpiresAt = new Date(Date.now() + MAX_SESSION_AGE_MS);
  await UserSession.create({
    userId: user._id,
    sessionId,
    tokenFamilyId,
    refreshTokenHash: hashToken(refreshToken),
    refreshTokenJti: jti,
    clientType,
    expiresAt: new Date(Math.min(claims.exp * 1000, absoluteExpiresAt.getTime())),
    absoluteExpiresAt,
    userAgent: cleanUserAgent(req?.get?.("user-agent") || req?.headers?.["user-agent"]),
  });
  // Remove the legacy single-device plaintext token when the account next signs in.
  if (user.refreshToken) {
    user.refreshToken = null;
    await user.save();
  }
  const sessionClaims = { sessionId, tokenFamilyId, jti };
  return { accessToken: generateAccessToken(user, sessionClaims), refreshToken, sessionId };
};

const validateLiveUser = async (userId, clientType) => {
  const user = await User.findById(userId).populate({ path: "role", select: "name permissions type isActive" });
  if (!user || !user.isActive) throw new ApiError(401, "Invalid or expired refresh token");
  if (clientType === "captain_app") {
    // Captain sessions start before cab-backend grants the captain actor (registration in progress),
    // so only an explicitly revoked captain assignment blocks refresh.
    const assignment = await getUserActorAssignment(user._id, "captain");
    if (assignment?.status === "revoked") throw new ApiError(403, "Captain actor assignment is revoked");
  } else if (user.type === "customer") {
    const assignment = await getUserActorAssignment(user._id, "customer");
    if (!assignment || assignment.status !== "active") throw new ApiError(403, "Customer actor assignment is not active");
  } else if (!user.role?.isActive) {
    throw new ApiError(403, "Your role is inactive");
  }
  return user;
};

export const rotateUserSession = async (token) => {
  if (!token) throw new ApiError(401, "Refresh token missing");
  let claims;
  try { claims = verifyRefreshToken(token); } catch { throw new ApiError(401, "Invalid or expired refresh token"); }
  if (!claims.sessionId || !claims.tokenFamilyId || !claims.jti) throw new ApiError(401, "Refresh session is no longer valid");

  const session = await UserSession.findOne({ sessionId: claims.sessionId, userId: claims.id, tokenFamilyId: claims.tokenFamilyId });
  if (!session || session.status !== "active" || session.expiresAt <= new Date()) throw new ApiError(401, "Invalid refresh token");
  if (session.refreshTokenJti !== claims.jti || !hashMatches(session.refreshTokenHash, token)) {
    // A simultaneous request can arrive just after the winner rotates. Give that narrow race a retry response;
    // older replay is treated as compromise and only revokes this session family.
    const justRotated = session.lastRotationAt && Date.now() - session.lastRotationAt.getTime() <= 5000;
    if (justRotated && session.rotatedTokenJtis.includes(claims.jti)) {
      throw new ApiError(409, "Refresh already processed; use the latest session token");
    }
    if (!justRotated && session.rotatedTokenJtis.includes(claims.jti)) {
      const compromised = await UserSession.updateOne({ _id: session._id, status: "active" }, { $set: { status: "compromised", revokedAt: new Date(), revokeReason: "refresh_token_reuse" } });
      if (compromised.modifiedCount === 1) {
        await UserSessionAudit.create({
          userId: session.userId,
          sessionId: session.sessionId,
          tokenFamilyId: session.tokenFamilyId,
          tokenJti: claims.jti,
          eventType: "refresh_token_reuse",
        });
      }
    }
    throw new ApiError(401, "Invalid refresh token");
  }

  const user = await validateLiveUser(claims.id, session.clientType);
  const newJti = randomUUID();
  const newRefreshToken = generateRefreshToken(user, { sessionId: session.sessionId, tokenFamilyId: session.tokenFamilyId, jti: newJti });
  const newClaims = verifyRefreshToken(newRefreshToken);
  const now = new Date();
  const result = await UserSession.updateOne({
    _id: session._id,
    status: "active",
    refreshTokenJti: claims.jti,
    refreshTokenHash: hashToken(token),
    expiresAt: { $gt: now },
    absoluteExpiresAt: { $gt: now },
  }, {
    $set: { refreshTokenHash: hashToken(newRefreshToken), refreshTokenJti: newJti, lastUsedAt: now, lastRotationAt: now, replacedByJti: newJti, expiresAt: new Date(Math.min(newClaims.exp * 1000, session.absoluteExpiresAt.getTime())) },
    $push: { rotatedTokenJtis: claims.jti },
  });
  if (result.modifiedCount !== 1) throw new ApiError(401, "Invalid refresh token");
  return { accessToken: generateAccessToken(user, { sessionId: session.sessionId, tokenFamilyId: session.tokenFamilyId, jti: newJti }), refreshToken: newRefreshToken };
};

export const revokeSessionByRefreshToken = async (userId, token) => {
  let claims;
  try { claims = verifyRefreshToken(token); } catch { return false; }
  if (String(claims.id) !== String(userId) || !claims.sessionId) return false;
  const result = await UserSession.updateOne({ userId, sessionId: claims.sessionId, tokenFamilyId: claims.tokenFamilyId, status: "active" }, { $set: { status: "revoked", revokedAt: new Date(), revokeReason: "logout" } });
  return result.modifiedCount === 1;
};

export const revokeAllUserSessions = (userId) => UserSession.updateMany(
  { userId, status: "active" },
  { $set: { status: "revoked", revokedAt: new Date(), revokeReason: "logout_all" } },
);

export const listUserSessions = (userId, currentSessionId) => UserSession.find({ userId, status: "active", expiresAt: { $gt: new Date() } })
  .select("sessionId clientType createdAt lastUsedAt expiresAt")
  .lean()
  .then((sessions) => sessions.map(({ sessionId, clientType, createdAt, lastUsedAt, expiresAt }) => ({ sessionId, clientType, createdAt, lastUsedAt, expiresAt, current: sessionId === currentSessionId })));

export const revokeUserSession = async (userId, sessionId) => {
  const result = await UserSession.updateOne({ userId, sessionId, status: "active" }, { $set: { status: "revoked", revokedAt: new Date(), revokeReason: "session_revoked" } });
  return result.modifiedCount === 1;
};

export const markExpiredSessions = () => UserSession.updateMany(
  { status: "active", expiresAt: { $lte: new Date() } },
  { $set: { status: "expired", revokeReason: "expired" } },
);
