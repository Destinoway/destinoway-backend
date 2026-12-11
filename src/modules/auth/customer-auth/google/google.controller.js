import { asyncHandler } from "../../../../middleware/asyncHandler.js";
import {
  sendError,
  sendSuccess,
} from "../../../../utils/response/ApiResponse.js";

import User from "../../../user/user.model.js";
import { findOrCreateAndMergeUser } from "../auth.service.js";
import { createUserSession } from "../../session.service.js";

export const googleLogin = asyncHandler(async (req, res) => {
  try {
    const { email, name, image, googleId } = req.body;


    if (!email) {
      return sendError(res, "Email is required", 400);
    }

    let user;

    try {
      user = await findOrCreateAndMergeUser({
        email,
        name,
        avatar: image,
        googleId,
        provider: "google",
      });
    } catch (err) {
      if (err.code === 11000 || err.message.includes("duplicate")) {

        // A concurrent login created/linked the account first: load it by email
        // (a missing googleId must not be used as a filter, it matches any user).
        user = await User.findOne({ email: email.toLowerCase().trim() });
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

    const { accessToken, refreshToken, sessionId } = await createUserSession(user, "customer_app", req);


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

    return sendError(res, "Google login failed", 500);
  }
});
