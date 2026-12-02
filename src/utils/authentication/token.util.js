import { signUserToken, verifyUserToken } from "./jwtConfig.js";

export const generateAccessToken = (user, session = null) => signUserToken(user, "access", session);
export const generateRefreshToken = (user, session = null) => signUserToken(user, "refresh", session);
export const generateEmailVerificationToken = (user) =>
  signUserToken(user, "email_verification");

export const verifyAccessToken = (token) => verifyUserToken(token, "access");
export const verifyRefreshToken = (token) => verifyUserToken(token, "refresh");
export const verifyEmailVerificationToken = (token) =>
  verifyUserToken(token, "email_verification");
