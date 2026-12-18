import { asyncHandler } from "../../../../middleware/asyncHandler.js";
import { parseMobileNumber } from "../../../../utils/mobileNumber.js";
import {
  sendError,
  sendSuccess,
} from "../../../../utils/response/ApiResponse.js";

import { findOrCreateAndMergeUser } from "../auth.service.js";
import {
  findOrCreateCaptainUser,
  sendOTPService,
  verifyCaptainRegistrationMobile,
  verifyOTPForRequest,
} from "./otp.service.js";
import { createUserSession } from "../../session.service.js";

export const sendOTP = asyncHandler(async (req, res) => {
  const { mobile, mobileCountryCode } = parseMobileNumber(req.body.mobile, req.body.mobileCountryCode);

  if (!mobile) {
    return sendError(res, "Invalid mobile number", 400);
  }

  await sendOTPService(mobile, mobileCountryCode);

  return sendSuccess(res, "OTP sent successfully");
});

export const createVerifyCaptainRegistrationOTPHandler = (
  verifyMobile = verifyCaptainRegistrationMobile,
  resolveCaptainUser = findOrCreateCaptainUser,
  createSession = createUserSession,
) =>
  asyncHandler(async (req, res) => {
    const { mobile, mobileCountryCode } = parseMobileNumber(
      req.body.mobile,
      req.body.mobileCountryCode,
    );
    const otp = String(req.body.otp || "");

    if (!mobile || !otp) {
      return sendError(res, "Invalid mobile or OTP", 400);
    }

    const proof = await verifyMobile(
      mobile,
      otp,
      mobileCountryCode,
      req.ip,
    );

    const { user, created, customerAssignmentActive } = await resolveCaptainUser(
      mobile,
      mobileCountryCode,
    );
    if (!user.isActive) {
      return sendError(res, "Account is deactivated", 403);
    }
    if (customerAssignmentActive === false) {
      return sendError(res, "Customer actor access denied", 403);
    }

    const { accessToken, refreshToken, sessionId } = await createSession(
      user,
      "captain_app",
      req,
    );

    return sendSuccess(res, "Mobile verified for Captain registration", {
      ...proof,
      globalUserId: user._id.toString(),
      // true when this mobile already belonged to an app user, so the Captain
      // app can prefill the registration form from the profile below.
      existingUser: !created,
      mobile: user.mobile,
      mobileCountryCode: user.mobileCountryCode || mobileCountryCode,
      name: user.name || null,
      email: user.email || null,
      dateOfBirth: user.dateOfBirth || null,
      gender: user.gender || null,
      city: user.city || null,
      state: user.state || null,
      avatar: user.avatar || null,
      isEmailVerified: user.isEmailVerified ?? false,
      accessToken,
      refreshToken,
      sessionId,
    });
  });

export const verifyCaptainRegistrationOTP =
  createVerifyCaptainRegistrationOTPHandler();

export const verifyOTP = asyncHandler(async (req, res) => {
  const { mobile, mobileCountryCode } = parseMobileNumber(req.body.mobile, req.body.mobileCountryCode);
  const otp = String(req.body.otp || "");

  if (!mobile || !otp) {
    return sendError(res, "Invalid mobile or OTP", 400);
  }

  await verifyOTPForRequest(req, mobile, otp, mobileCountryCode);

  const user = await findOrCreateAndMergeUser({
    mobile,
    mobileCountryCode,
    provider: "otp",
  });

  if (!user.isActive) {
    return sendError(res, "Account is deactivated", 403);
  }

  const { accessToken, refreshToken, sessionId } = await createUserSession(user, "customer_app", req);

  // ✅ PROFILE COMPLETION CHECK
  user.profileCompleted = !!(user.name && user.email && user.mobile);

  await user.save();

  return sendSuccess(res, "Login successful", {
    _id: user._id,
    mobile: user.mobile,
    mobileCountryCode: user.mobileCountryCode || "+91",
    email: user.email || null,
    name: user.name || null,

    avatar: user.avatar || null,
    googleId: user.googleId || null,
    providers: user.providers || [],

    isEmailVerified: user.isEmailVerified ?? false,
    isMobileVerified: user.isMobileVerified ?? false,

    accessToken,
    refreshToken,
    sessionId,
    profileCompleted: user.profileCompleted,
    profilePopupDismissed: user.profilePopupDismissed,
  });
});
