import mongoose from "mongoose";
import User from "../modules/user/user.model.js";
import { getUserActorAssignment } from "../modules/user/userActorAssignment.service.js";
import { verifyAccessToken } from "../utils/authentication/token.util.js";

const authorizationError = (res, status, code, message) =>
  res.status(status).json({ success: false, code, message });

export const protectCustomer = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return authorizationError(res, 401, "INVALID_ACCESS_TOKEN", "No token provided");
    }

    const token = authHeader.split(" ")[1];

    let decoded;
    try {
      decoded = verifyAccessToken(token);
      req.sessionId = decoded.sessionId || null;
    } catch (err) {

      return authorizationError(res, 401, "INVALID_ACCESS_TOKEN", "Invalid or expired token");
    }

    if (!decoded?.id || !mongoose.isObjectIdOrHexString(decoded.id)) {
      return authorizationError(res, 401, "INVALID_ACCESS_TOKEN", "Invalid token payload");
    }

    const user = await User.findById(decoded.id).select("-password");

    if (!user) {
      return authorizationError(res, 404, "GLOBAL_USER_NOT_FOUND", "User not found");
    }

    if (!user.isActive) {
      return authorizationError(res, 403, "GLOBAL_ACCOUNT_INACTIVE", "Account deactivated");
    }

    if (user.type !== "customer") {
      return authorizationError(res, 403, "ACTOR_ASSIGNMENT_NOT_FOUND", "Customer actor assignment is not active");
    }

    const assignment = await getUserActorAssignment(user._id, "customer");
    if (!assignment || assignment.status !== "active") {
      const code = assignment?.status === "revoked"
        ? "ACTOR_ASSIGNMENT_REVOKED"
        : "ACTOR_ASSIGNMENT_NOT_FOUND";
      return authorizationError(res, 403, code, "Customer actor assignment is not active");
    }

    req.user = user;

    next();
  } catch (err) {

    return authorizationError(res, 500, "AUTHORIZATION_SERVICE_ERROR", "Authorization could not be completed");
  }
};
