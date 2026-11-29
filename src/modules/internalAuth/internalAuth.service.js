import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import User from "../user/user.model.js";

export const validateCustomerAccessToken = async (accessToken) => {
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
  ) {
    return null;
  }

  const user = await User.findById(decoded.id).select("_id type isActive");
  if (!user || !user.isActive || user.type !== "customer") return null;

  return {
    userId: user._id.toString(),
    type: "customer",
  };
};
