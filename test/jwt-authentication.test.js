import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import test from "node:test";
import User from "../src/modules/user/user.model.js";
import { refreshAccessToken as refreshCustomerAccessToken } from "../src/modules/auth/customer-auth/refresh.controller.js";
import {
  generateAccessToken,
  generateEmailVerificationToken,
  generateRefreshToken,
  verifyAccessToken,
  verifyEmailVerificationToken,
  verifyRefreshToken,
} from "../src/utils/authentication/token.util.js";

const TEST_ACCESS_SECRET = "test-access-secret-with-more-than-32-bytes";
const TEST_REFRESH_SECRET = "test-refresh-secret-with-more-than-32-bytes";
const CONFIG = {
  JWT_SECRET: TEST_ACCESS_SECRET,
  JWT_REFRESH_SECRET: TEST_REFRESH_SECRET,
  JWT_ISSUER: "test-main-backend",
  JWT_ACCESS_AUDIENCE: "test-api",
  JWT_REFRESH_AUDIENCE: "test-refresh",
  JWT_EMAIL_VERIFICATION_AUDIENCE: "test-email-verification",
  JWT_ALGORITHM: "HS256",
  JWT_ACCESS_EXPIRES_IN: "60m",
  JWT_REFRESH_EXPIRES_IN: "7d",
  JWT_EMAIL_VERIFICATION_EXPIRES_IN: "1d",
  JWT_LEGACY_TOKENS_UNTIL: "2099-01-01T00:00:00.000Z",
};

const setJwtConfig = (t, overrides = {}) => {
  const values = { ...CONFIG, ...overrides };
  const previous = Object.fromEntries(
    Object.keys(values).map((key) => [key, process.env[key]]),
  );
  Object.assign(process.env, values);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
};

const testUser = { _id: "65a000000000000000000001", role: "staff-role-id" };

test("centralized access, refresh, and verification tokens carry distinct claims and audiences", (t) => {
  setJwtConfig(t);
  const access = jwt.decode(generateAccessToken(testUser));
  const refresh = jwt.decode(generateRefreshToken(testUser));
  const verification = jwt.decode(generateEmailVerificationToken(testUser));

  assert.equal(access.tokenType, "access");
  assert.equal(access.iss, CONFIG.JWT_ISSUER);
  assert.equal(access.aud, CONFIG.JWT_ACCESS_AUDIENCE);
  assert.equal(access.id, testUser._id);
  assert.equal(access.role, testUser.role);
  assert.equal(access.exp - access.iat, 3600);
  assert.equal(refresh.tokenType, "refresh");
  assert.equal(refresh.aud, CONFIG.JWT_REFRESH_AUDIENCE);
  assert.equal(refresh.exp - refresh.iat, 7 * 24 * 3600);
  assert.equal(verification.tokenType, "email_verification");
  assert.equal(verification.aud, CONFIG.JWT_EMAIL_VERIFICATION_AUDIENCE);
  assert.equal(verification.exp - verification.iat, 24 * 3600);
});

test("valid access token is accepted and expired, tampered, unsupported-algorithm, issuer, and audience tokens are rejected", (t) => {
  setJwtConfig(t);
  const valid = generateAccessToken(testUser);
  assert.equal(verifyAccessToken(valid).id, testUser._id);

  const signModern = (payload, options = {}, secret = TEST_ACCESS_SECRET) =>
    jwt.sign(payload, secret, {
      algorithm: "HS256",
      issuer: CONFIG.JWT_ISSUER,
      audience: CONFIG.JWT_ACCESS_AUDIENCE,
      expiresIn: "60m",
      ...options,
    });

  assert.throws(() => verifyAccessToken(signModern({ id: testUser._id }, { expiresIn: -1 })));
  assert.throws(() => verifyAccessToken(`${valid.slice(0, -1)}x`));
  assert.throws(() => verifyAccessToken(signModern({ id: testUser._id }, { algorithm: "HS384" })));
  assert.throws(() => verifyAccessToken(signModern({ id: testUser._id }, { issuer: "wrong-issuer" })));
  assert.throws(() => verifyAccessToken(signModern({ id: testUser._id }, { audience: "wrong-audience" })));
  assert.throws(() => verifyAccessToken(signModern({ role: "role-id" })));
});

test("access, refresh, and email-verification purposes cannot be substituted", (t) => {
  setJwtConfig(t);
  const access = generateAccessToken(testUser);
  const refresh = generateRefreshToken(testUser);
  const emailVerification = generateEmailVerificationToken(testUser);

  assert.throws(() => verifyAccessToken(refresh));
  assert.throws(() => verifyEmailVerificationToken(access));
  assert.throws(() => verifyRefreshToken(access));
  assert.throws(() => verifyAccessToken(emailVerification));
  assert.equal(verifyRefreshToken(refresh).tokenType, "refresh");
  assert.equal(verifyEmailVerificationToken(emailVerification).tokenType, "email_verification");
});

test("legacy token acceptance is bounded by the configured cutoff and old token lifetime", (t) => {
  setJwtConfig(t);
  const legacyAccess = jwt.sign({ id: testUser._id, role: testUser.role }, TEST_ACCESS_SECRET, {
    algorithm: "HS256",
    expiresIn: "60m",
  });
  const legacyRefresh = jwt.sign({ id: testUser._id, role: testUser.role }, TEST_REFRESH_SECRET, {
    algorithm: "HS256",
    expiresIn: "7d",
  });
  const legacyVerification = jwt.sign({ id: testUser._id }, TEST_ACCESS_SECRET, {
    algorithm: "HS256",
    expiresIn: "1d",
  });

  assert.equal(verifyAccessToken(legacyAccess).id, testUser._id);
  assert.equal(verifyRefreshToken(legacyRefresh).id, testUser._id);
  assert.equal(verifyEmailVerificationToken(legacyVerification).id, testUser._id);
  assert.throws(() => verifyAccessToken(legacyRefresh));
  assert.throws(() => verifyAccessToken(legacyVerification));
});

test("legacy tokens are rejected after cutoff and invalid JWT configuration fails closed", (t) => {
  setJwtConfig(t, { JWT_LEGACY_TOKENS_UNTIL: "2000-01-01T00:00:00.000Z" });
  const legacyAccess = jwt.sign({ id: testUser._id }, TEST_ACCESS_SECRET, {
    algorithm: "HS256",
    expiresIn: "60m",
  });
  assert.throws(() => verifyAccessToken(legacyAccess));
  process.env.JWT_REFRESH_SECRET = TEST_ACCESS_SECRET;
  assert.throws(
    () => generateAccessToken(testUser),
    /configuration is missing or invalid/i,
  );
  process.env.JWT_REFRESH_SECRET = "too-short";
  assert.throws(
    () => generateAccessToken(testUser),
    /configuration is missing or invalid/i,
  );
});

test("inactive global users cannot receive a new access token from Customer refresh", async (t) => {
  setJwtConfig(t);
  const refreshToken = generateRefreshToken(testUser);
  t.mock.method(User, "findById", async () => ({
    _id: testUser._id,
    isActive: false,
    refreshToken,
  }));
  const res = {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return body; },
  };

  await refreshCustomerAccessToken({ body: { refreshToken } }, res);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.success, false);
  assert.equal(Object.hasOwn(res.body, "accessToken"), false);
});

test("inactive global users cannot receive a new access token from Admin/Staff refresh", async (t) => {
  setJwtConfig(t);
  let deleted = false;
  t.mock.module("../src/utils/cache/authCache.js", {
    namedExports: {
      deleteRefreshToken: async () => { deleted = true; },
      deleteVerifyToken: async () => {},
      isRefreshTokenValid: async () => true,
      isVerifyTokenValid: async () => true,
      saveRefreshToken: async () => {},
    },
  });
  t.mock.method(User, "findById", () => ({
    populate: async () => ({ _id: testUser._id, isActive: false, role: { isActive: true } }),
  }));

  const { refreshAccessToken } = await import(
    "../src/modules/auth/admin-auth/auth.service.js"
  );
  const refreshToken = generateRefreshToken(testUser);
  await assert.rejects(
    refreshAccessToken(refreshToken),
    (error) => error.statusCode === 401,
  );
  assert.equal(deleted, false);
});
