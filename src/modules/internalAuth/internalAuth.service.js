import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import User from "../user/user.model.js";

const CUSTOMER_IDENTITY_FIELDS = "_id type isActive";
const CUSTOMER_PROFILE_FIELDS =
  "_id type isActive name email mobileCountryCode mobile avatar";

const getCustomerIdFromAccessToken = (accessToken) => {
  let decoded;
  try {
    decoded = jwt.verify(accessToken, process.env.JWT_SECRET, {
      algorithms: ["HS256"],
    });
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

  return user;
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
