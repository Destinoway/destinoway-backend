import assert from "node:assert/strict";
import test from "node:test";
import {
  createUserSession,
  rotateUserSession,
} from "../src/modules/auth/session.service.js";
import UserSession from "../src/modules/auth/userSession.model.js";
import UserSessionAudit from "../src/modules/auth/userSessionAudit.model.js";
import User from "../src/modules/user/user.model.js";
import {
  verifyAccessToken,
  verifyRefreshToken,
} from "../src/utils/authentication/token.util.js";

const CONFIG = {
  JWT_SECRET: "test-access-secret-with-more-than-32-bytes",
  JWT_REFRESH_SECRET: "test-refresh-secret-with-more-than-32-bytes",
  JWT_ISSUER: "test-main-backend",
  JWT_ACCESS_AUDIENCE: "test-api",
  JWT_REFRESH_AUDIENCE: "test-refresh",
  JWT_EMAIL_VERIFICATION_AUDIENCE: "test-email-verification",
  JWT_ALGORITHM: "HS256",
  JWT_ACCESS_EXPIRES_IN: "15m",
  JWT_REFRESH_EXPIRES_IN: "7d",
  JWT_EMAIL_VERIFICATION_EXPIRES_IN: "1d",
};

const setupConfig = (t) => {
  const before = Object.fromEntries(
    Object.keys(CONFIG).map((key) => [key, process.env[key]]),
  );
  Object.assign(process.env, CONFIG);
  t.after(() =>
    Object.entries(before).forEach(([key, value]) =>
      value === undefined
        ? delete process.env[key]
        : (process.env[key] = value),
    ),
  );
};

const user = () => ({
  _id: "65a000000000000000000001",
  type: "staff",
  role: {
    _id: "65a000000000000000000002",
    isActive: true,
    name: "operator",
    permissions: {},
  },
  isActive: true,
});

test("independent sessions store only token HMACs and issue session-bound claims", async (t) => {
  setupConfig(t);
  const created = [];
  t.mock.method(UserSession, "create", async (record) => {
    created.push(record);
    return record;
  });
  const first = await createUserSession(user(), "staff_dashboard", {
    headers: { "user-agent": "test\r\nagent" },
  });
  const second = await createUserSession(user(), "staff_dashboard", {});
  const firstClaims = verifyRefreshToken(first.refreshToken);
  assert.notEqual(first.sessionId, second.sessionId);
  assert.notEqual(firstClaims.jti, verifyRefreshToken(second.refreshToken).jti);
  assert.equal(firstClaims.sessionId, first.sessionId);
  assert.equal(firstClaims.tokenFamilyId, created[0].tokenFamilyId);
  assert.equal(
    created[0].refreshTokenHash,
    requireHexHash(created[0].refreshTokenHash),
  );
  assert.equal(created[0].refreshTokenHash.includes(first.refreshToken), false);
  assert.equal(created[0].userAgent, "test  agent");
  assert.equal(verifyAccessToken(first.accessToken).sessionId, first.sessionId);
});

test("only one concurrent rotation wins and an older replay compromises only its session", async (t) => {
  setupConfig(t);
  let session;
  t.mock.method(UserSession, "create", async (record) => {
    session = {
      ...record,
      status: "active",
      rotatedTokenJtis: [],
      lastRotationAt: null,
    };
    return session;
  });
  t.mock.method(UserSession, "findOne", async () => session);
  t.mock.method(UserSessionAudit, "create", async () => ({}));
  t.mock.method(User, "findById", () => ({ populate: async () => user() }));
  t.mock.method(UserSession, "updateOne", async (query, update) => {
    if (
      query.status === "active" &&
      query.refreshTokenJti === session.refreshTokenJti &&
      query.refreshTokenHash === session.refreshTokenHash
    ) {
      Object.assign(session, update.$set);
      session.rotatedTokenJtis = [
        ...session.rotatedTokenJtis,
        update.$push.rotatedTokenJtis,
      ];
      return { modifiedCount: 1 };
    }
    if (update.$set.status === "compromised") {
      session.status = "compromised";
      return { modifiedCount: 1 };
    }
    return { modifiedCount: 0 };
  });

  const issued = await createUserSession(user(), "staff_dashboard", {});
  const concurrent = await Promise.allSettled([
    rotateUserSession(issued.refreshToken),
    rotateUserSession(issued.refreshToken),
  ]);
  assert.equal(
    concurrent.filter((result) => result.status === "fulfilled").length,
    1,
  );
  assert.equal(session.status, "active");
  const rotated = concurrent.find(
    (result) => result.status === "fulfilled",
  ).value;
  await assert.rejects(
    rotateUserSession(issued.refreshToken),
    (error) => error.statusCode === 409,
  );
  assert.equal(session.status, "active"); // within race window

  session.lastRotationAt = new Date(Date.now() - 6000);
  await assert.rejects(
    rotateUserSession(issued.refreshToken),
    /Invalid refresh token/,
  );
  assert.equal(session.status, "compromised");
  assert.equal(session.refreshTokenHash.includes(rotated.refreshToken), false);
});

const requireHexHash = (value) =>
  /^[a-f0-9]{64}$/.test(value) ? value : "invalid";
