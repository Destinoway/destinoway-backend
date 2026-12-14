import bcrypt from "bcryptjs";
import ApiError from "../../../utils/response/ApiError.js";
import User from "../../user/user.model.js";

import {
  verifyEmailVerificationToken,
} from "../../../utils/authentication/token.util.js";

import {
  deleteVerifyToken,
  isVerifyTokenValid,
} from "../../../utils/cache/authCache.js";
import { createUserSession, rotateUserSession, revokeSessionByRefreshToken } from "../session.service.js";

export const loginUser = async ({ email, password }, req) => {
  if (!email || !password) {
    throw new ApiError(400, "Email & password required");
  }

  const user = await User.findOne({ email }).select("+password").populate({
    path: "role",
    select: "name permissions type isActive", // ✅ FIX
  });

  if (!user) throw new ApiError(401, "Invalid credentials");

  // 🔥 USER ACTIVE CHECK
  if (!user.isActive) {
    throw new ApiError(403, "Your account is deactivated");
  }

  // 🔥 ROLE ACTIVE CHECK
  if (!user.role?.isActive) {
    throw new ApiError(403, "Your role is inactive");
  }

  const isMatch = await bcrypt.compare(password, user.password);
  if (!isMatch) throw new ApiError(401, "Invalid credentials");

  const { accessToken, refreshToken, sessionId } = await createUserSession(
    user,
    user.role?.type === "admin" ? "admin_dashboard" : "staff_dashboard",
    req,
  );

  return {
    accessToken,
    refreshToken,
    sessionId,

    user: {
      id: user._id,
      name: user.name,
      email: user.email,
      mobile: user.mobile,
      mobileCountryCode: user.mobileCountryCode || "+91",

      role: user.role?.name || null, //
      type: user.role?.type || null,
      permissions: user.role?.permissions || {},
    },
  };
};
export const refreshAccessToken = async (token) => {
  return rotateUserSession(token);
};

export const logoutUser = async (userId, token) => {
  if (!userId || !token) {
    throw new ApiError(400, "User ID and token are required");
  }

  return revokeSessionByRefreshToken(userId, token);
};

export const verifyEmailService = async (token) => {
  if (!token) {
    throw new ApiError(400, "Verification token is required");
  }

  let decoded;

  try {
    decoded = verifyEmailVerificationToken(token);
  } catch {
    throw new ApiError(400, "Invalid or expired token");
  }

  const isValid = await isVerifyTokenValid(decoded.id, token);

  if (!isValid) {
    throw new ApiError(400, "Token already used or invalid");
  }

  const user = await User.findById(decoded.id);

  if (!user) throw new ApiError(404, "User not found");

  if (user.isEmailVerified) {
    throw new ApiError(400, "Email already verified");
  }

  user.isEmailVerified = true;
  await user.save();

  await deleteVerifyToken(decoded.id, token);

  return true;
};
