import mongoose from "mongoose";
import User from "../user/user.model.js";
import {
  getUserActorAssignment,
  getUserActorAssignments,
} from "../user/userActorAssignment.service.js";
import {
  verifyAccessToken,
  verifyEmailVerificationToken,
  verifyRefreshToken,
} from "../../utils/authentication/token.util.js";
import { JwtConfigurationError } from "../../utils/authentication/jwtConfig.js";

const CUSTOMER_IDENTITY_FIELDS = "_id type isActive";
const CUSTOMER_PROFILE_FIELDS =
  "_id type isActive name email mobileCountryCode mobile avatar";

const getCustomerIdFromAccessToken = (accessToken) => {
  let decoded;
  try {
    decoded = verifyAccessToken(accessToken);
  } catch {
    return null;
  }

  if (
    !decoded ||
    typeof decoded !== "object" ||
    typeof decoded.exp !== "number" ||
    !Number.isFinite(decoded.exp) ||
    typeof decoded.id !== "string" ||
    !mongoose.isObjectIdOrHexString(decoded.id)
  ) return null;

  return decoded.id;
};

const findActiveCustomer = async (accessToken, fields) => {
  const userId = getCustomerIdFromAccessToken(accessToken);
  if (!userId) return null;

  const user = await User.findById(userId).select(fields);
  if (!user || !user.isActive || user.type !== "customer") return null;
  const assignment = await getUserActorAssignment(user._id, "customer");
  if (!assignment || assignment.status !== "active") return null;

  return user;
};

export class ActorValidationError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.name = "ActorValidationError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

const verifiedAccessToken = (accessToken) => {
  try {
    return verifyAccessToken(accessToken);
  } catch (error) {
    if (error instanceof JwtConfigurationError) {
      throw new ActorValidationError(
        503,
        "TOKEN_VALIDATION_CONFIGURATION_ERROR",
        "Token validation is temporarily unavailable",
      );
    }

    for (const verifier of [verifyRefreshToken, verifyEmailVerificationToken]) {
      try {
        verifier(accessToken);
        throw new ActorValidationError(
          401,
          "INVALID_TOKEN_PURPOSE",
          "Token is not an access token",
        );
      } catch (purposeError) {
        if (purposeError instanceof ActorValidationError) throw purposeError;
        if (purposeError instanceof JwtConfigurationError) {
          throw new ActorValidationError(
            503,
            "TOKEN_VALIDATION_CONFIGURATION_ERROR",
            "Token validation is temporarily unavailable",
          );
        }
      }
    }

    throw new ActorValidationError(401, "INVALID_ACCESS_TOKEN", "Access token is invalid or expired");
  }
};

export const validateActorAccessToken = async (accessToken, requestedActor) => {
  if (!["customer", "captain"].includes(requestedActor)) {
    throw new ActorValidationError(400, "UNSUPPORTED_ACTOR", "requestedActor is not supported");
  }

  const decoded = verifiedAccessToken(accessToken);
  if (!mongoose.isObjectIdOrHexString(decoded.id)) {
    throw new ActorValidationError(401, "INVALID_ACCESS_TOKEN", "Access token identity is invalid");
  }

  const userFields =
    requestedActor === "customer"
      ? "_id type isActive isMobileVerified mobile mobileCountryCode"
      : "_id type isActive isMobileVerified";
  const user = await User.findById(decoded.id).select(userFields);
  if (!user) {
    throw new ActorValidationError(404, "GLOBAL_USER_NOT_FOUND", "Global user was not found");
  }
  if (!user.isActive) {
    throw new ActorValidationError(403, "GLOBAL_ACCOUNT_INACTIVE", "Global user account is inactive");
  }
  if (requestedActor === "customer" && user.type !== "customer") {
    throw new ActorValidationError(403, "ACTOR_ASSIGNMENT_NOT_FOUND", "Customer actor assignment is not active");
  }

  const assignments = await getUserActorAssignments(user._id);
  const requestedAssignment = assignments.find(
    (assignment) => assignment.actorType === requestedActor,
  );
  const permittedActors = assignments
    .filter((assignment) => assignment.status === "active")
    .map((assignment) => assignment.actorType)
    .sort((left, right) => ({ customer: 0, captain: 1 }[left] - { customer: 0, captain: 1 }[right]));
  const exposeVerifiedMobile =
    requestedActor === "customer" && user.isMobileVerified === true;

  if (!requestedAssignment || requestedAssignment.status !== "active") {
    const revoked = requestedAssignment?.status === "revoked";
    throw new ActorValidationError(
      403,
      revoked ? "ACTOR_ASSIGNMENT_REVOKED" : "ACTOR_ASSIGNMENT_NOT_FOUND",
      "Requested actor assignment is not active",
    );
  }

  return {
    identity: {
      globalUserId: user._id.toString(),
      requestedActor,
      assignmentStatus: "active",
      accountStatus: "active",
      mobileVerified: user.isMobileVerified === true,
      mobileCountryCode:
        exposeVerifiedMobile ? user.mobileCountryCode || null : null,
      mobile: exposeVerifiedMobile ? user.mobile || null : null,
    },
    permittedActors,
  };
};

export const validateCustomerAccessToken = async (accessToken) => {
  const user = await findActiveCustomer(accessToken, CUSTOMER_IDENTITY_FIELDS);
  if (!user) return null;

  return {
    userId: user._id.toString(),
    type: "customer",
  };
};

export const getCustomerProfileForAccessToken = async (accessToken) => {
  const user = await findActiveCustomer(accessToken, CUSTOMER_PROFILE_FIELDS);
  if (!user) return null;

  return {
    name: user.name ?? null,
    email: user.email ?? null,
    mobileCountryCode: user.mobileCountryCode ?? null,
    mobile: user.mobile ?? null,
    avatar: user.avatar ?? null,
  };
};
