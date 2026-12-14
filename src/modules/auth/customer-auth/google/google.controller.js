import { asyncHandler } from "../../../../middleware/asyncHandler.js";
import {
  sendError,
  sendSuccess,
} from "../../../../utils/response/ApiResponse.js";

import User from "../../../user/user.model.js";
import { findOrCreateAndMergeUser } from "../auth.service.js";
import { createUserSession } from "../../session.service.js";
import { GoogleAuthError, verifyGoogleIdToken } from "./googleIdToken.service.js";

export const createGoogleLoginHandler = ({
  verifyIdToken = verifyGoogleIdToken,
  resolveUser = findOrCreateAndMergeUser,
  createSession = createUserSession,
} = {}) => asyncHandler(async (req, res) => {
  try {
    // Only the verified token says who this is. Any email or googleId sent in
    // the body is ignored, otherwise anyone could log in as any customer.
    const { email, name, avatar, googleId } = await verifyIdToken(
      req.body?.idToken,
    );

    let user;

    try {
      user = await resolveUser({
        email,
        name,
        avatar,
        googleId,
        provider: "google",
      });
    } catch (err) {
      if (err.code === 11000 || err.message.includes("duplicate")) {

        // A concurrent login created/linked the account first: load it by email.
        user = await User.findOne({ email });
      } else {
        throw err;
      }
    }

    if (!user) {
      return sendError(res, "User creation failed", 500);
    }

    if (!user.isActive) {
      return sendError(res, "Account is deactivated", 403);
    }

    const { accessToken, refreshToken, sessionId } = await createSession(user, "customer_app", req);


    return sendSuccess(res, "Google login successful", {
      _id: user._id,
      email: user.email,
      name: user.name,
      mobile: user.mobile || null,
      mobileCountryCode: user.mobileCountryCode || "+91",
      avatar: user.avatar || null,
      type: user.type,
      accessToken,
      refreshToken,
      sessionId,

      // ✅ FIXED
      profileCompleted: user.profileCompleted,

      profilePopupDismissed: user.profilePopupDismissed,
    });
  } catch (err) {
    if (err instanceof GoogleAuthError) {
      return sendError(res, err.message, err.statusCode);
    }

    return sendError(res, "Google login failed", 500);
  }
});

export const googleLogin = createGoogleLoginHandler();
