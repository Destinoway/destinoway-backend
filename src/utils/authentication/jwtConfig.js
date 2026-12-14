import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";

const ALLOWED_ALGORITHM = "HS256";
const LEGACY_LIFETIMES_SECONDS = {
  access: 60 * 60,
  refresh: 7 * 24 * 60 * 60,
  email_verification: 24 * 60 * 60,
};
const LEGACY_LIFETIME_TOLERANCE_SECONDS = 2;

export class JwtConfigurationError extends Error {
  constructor() {
    super("JWT security configuration is missing or invalid");
    this.name = "JwtConfigurationError";
  }
}

const required = (name) => {
  const value = process.env[name]?.trim();
  if (!value) throw new JwtConfigurationError();
  return value;
};

const parseLifetime = (value) => {
  const match = /^(\d+)(s|m|h|d)$/.exec(value);
  if (!match || Number(match[1]) < 1) throw new JwtConfigurationError();
  const amount = Number(match[1]);
  const unitSeconds = { s: 1, m: 60, h: 3600, d: 86400 }[match[2]];
  if (!Number.isSafeInteger(amount * unitSeconds)) throw new JwtConfigurationError();
  return { value, seconds: amount * unitSeconds };
};

export const getJwtConfig = () => {
  const accessSecret = required("JWT_SECRET");
  const refreshSecret = required("JWT_REFRESH_SECRET");
  const issuer = required("JWT_ISSUER");
  const accessAudience = required("JWT_ACCESS_AUDIENCE");
  const refreshAudience = required("JWT_REFRESH_AUDIENCE");
  const emailVerificationAudience = required("JWT_EMAIL_VERIFICATION_AUDIENCE");
  const algorithm = required("JWT_ALGORITHM");

  if (
    accessSecret === refreshSecret ||
    Buffer.byteLength(accessSecret, "utf8") < 32 ||
    Buffer.byteLength(refreshSecret, "utf8") < 32 ||
    algorithm !== ALLOWED_ALGORITHM ||
    new Set([accessAudience, refreshAudience, emailVerificationAudience]).size !== 3
  ) {
    throw new JwtConfigurationError();
  }

  const legacyCutoffValue = process.env.JWT_LEGACY_TOKENS_UNTIL?.trim();
  const legacyCutoff = legacyCutoffValue ? Date.parse(legacyCutoffValue) : null;
  if (legacyCutoffValue && !Number.isFinite(legacyCutoff)) {
    throw new JwtConfigurationError();
  }

  const accessLifetime = parseLifetime(required("JWT_ACCESS_EXPIRES_IN"));
  const refreshLifetime = parseLifetime(required("JWT_REFRESH_EXPIRES_IN"));
  const emailVerificationLifetime = parseLifetime(
    required("JWT_EMAIL_VERIFICATION_EXPIRES_IN"),
  );
  if (
    accessLifetime.seconds > LEGACY_LIFETIMES_SECONDS.access ||
    refreshLifetime.seconds <= accessLifetime.seconds ||
    refreshLifetime.seconds > 30 * 24 * 60 * 60 ||
    emailVerificationLifetime.seconds > 7 * 24 * 60 * 60
  ) {
    throw new JwtConfigurationError();
  }

  return {
    accessSecret,
    refreshSecret,
    issuer,
    accessAudience,
    refreshAudience,
    emailVerificationAudience,
    algorithm,
    accessLifetime,
    refreshLifetime,
    emailVerificationLifetime,
    legacyCutoff,
  };
};

const tokenSettings = (config, tokenType) => {
  if (tokenType === "access") {
    return {
      secret: config.accessSecret,
      audience: config.accessAudience,
      lifetime: config.accessLifetime,
    };
  }
  if (tokenType === "refresh") {
    return {
      secret: config.refreshSecret,
      audience: config.refreshAudience,
      lifetime: config.refreshLifetime,
    };
  }
  return {
    secret: config.accessSecret,
    audience: config.emailVerificationAudience,
    lifetime: config.emailVerificationLifetime,
  };
};

const normalizeId = (user) => {
  const id = user?._id ?? user?.id;
  if (id === undefined || id === null || String(id).length === 0) {
    throw new TypeError("A user ID is required to issue a JWT");
  }
  return String(id);
};

export const signUserToken = (user, tokenType, session = null) => {
  const config = getJwtConfig();
  const { secret, audience, lifetime } = tokenSettings(config, tokenType);
  const payload = {
    id: normalizeId(user),
    tokenType,
  };
  if (tokenType !== "email_verification" && user.role !== undefined) {
    payload.role = user.role;
  }
  if (session) {
    payload.sessionId = session.sessionId;
    payload.tokenFamilyId = session.tokenFamilyId;
    payload.jti = session.jti || randomUUID();
  }

  return jwt.sign(payload, secret, {
    algorithm: config.algorithm,
    issuer: config.issuer,
    audience,
    expiresIn: lifetime.value,
  });
};

const hasModernClaims = (decoded) =>
  Object.hasOwn(decoded, "tokenType") ||
  Object.hasOwn(decoded, "iss") ||
  Object.hasOwn(decoded, "aud");

const verifyLegacyToken = (token, config, tokenType, secret) => {
  if (!config.legacyCutoff || Date.now() >= config.legacyCutoff) {
    throw new jwt.JsonWebTokenError("Invalid token");
  }

  const decoded = jwt.verify(token, secret, {
    algorithms: [config.algorithm],
  });
  if (!decoded || typeof decoded !== "object" || hasModernClaims(decoded)) {
    throw new jwt.JsonWebTokenError("Invalid token");
  }

  const allowedClaims = new Set(["id", "role", "iat", "exp"]);
  if (Object.keys(decoded).some((claim) => !allowedClaims.has(claim))) {
    throw new jwt.JsonWebTokenError("Invalid legacy token claims");
  }

  const expectedLifetime = LEGACY_LIFETIMES_SECONDS[tokenType];
  if (
    typeof decoded.id !== "string" ||
    typeof decoded.iat !== "number" ||
    typeof decoded.exp !== "number" ||
    decoded.exp <= decoded.iat ||
    decoded.exp - decoded.iat > expectedLifetime + LEGACY_LIFETIME_TOLERANCE_SECONDS
  ) {
    throw new jwt.JsonWebTokenError("Invalid legacy token claims");
  }
  return decoded;
};

export const verifyUserToken = (token, expectedType) => {
  const config = getJwtConfig();
  if (!token || typeof token !== "string") {
    throw new jwt.JsonWebTokenError("Invalid token");
  }

  const { secret, audience } = tokenSettings(config, expectedType);
  let decoded;
  let legacy = false;
  try {
    decoded = jwt.verify(token, secret, {
      algorithms: [config.algorithm],
      issuer: config.issuer,
      audience,
    });
  } catch (modernError) {
    const unverified = jwt.decode(token);
    if (unverified && typeof unverified === "object" && hasModernClaims(unverified)) {
      throw modernError;
    }
    decoded = verifyLegacyToken(token, config, expectedType, secret);
    legacy = true;
  }

  if (legacy) return decoded;

  if (
    !decoded ||
    typeof decoded !== "object" ||
    typeof decoded.id !== "string" ||
    decoded.id.length === 0 ||
    decoded.tokenType !== expectedType ||
    decoded.iss !== config.issuer ||
    decoded.aud !== audience ||
    typeof decoded.iat !== "number" ||
    !Number.isFinite(decoded.iat) ||
    typeof decoded.exp !== "number" ||
    !Number.isFinite(decoded.exp) ||
    decoded.exp <= decoded.iat
  ) {
    throw new jwt.JsonWebTokenError("Invalid token claims");
  }
  if (decoded.sessionId !== undefined || decoded.tokenFamilyId !== undefined || decoded.jti !== undefined) {
    if (
      typeof decoded.sessionId !== "string" ||
      typeof decoded.tokenFamilyId !== "string" ||
      typeof decoded.jti !== "string"
    ) throw new jwt.JsonWebTokenError("Invalid refresh session claims");
  }
  return decoded;
};
