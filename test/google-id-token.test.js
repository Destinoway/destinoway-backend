import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import jwt from "jsonwebtoken";
import { OAuth2Client } from "google-auth-library";
import { verifyGoogleIdToken } from "../src/modules/auth/customer-auth/google/googleIdToken.service.js";
import { createGoogleLoginHandler } from "../src/modules/auth/customer-auth/google/google.controller.js";

const CLIENT_ID = "web-client.apps.googleusercontent.com";
const KEY_ID = "test-key";
const makeKeys = () =>
  generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
const googleKeys = makeKeys();
const attackerKeys = makeKeys();

const now = () => Math.floor(Date.now() / 1000);
const makeToken = (claims = {}, privateKey = googleKeys.privateKey) =>
  jwt.sign(
    {
      iss: "https://accounts.google.com",
      aud: CLIENT_ID,
      sub: "google-sub-1",
      email: "Rahul@Example.com",
      email_verified: true,
      name: "Rahul",
      picture: "https://example.com/rahul.png",
      iat: now(),
      exp: now() + 3600,
      ...claims,
    },
    privateKey,
    { algorithm: "RS256", keyid: KEY_ID },
  );

// The real library verifies the token; only Google's certificates are replaced.
const makeClient = () => {
  const client = new OAuth2Client();
  client.getFederatedSignonCertsAsync = async () => ({
    certs: { [KEY_ID]: googleKeys.publicKey },
  });
  return client;
};

const setClientId = (t, value) => {
  const previous = process.env.GOOGLE_CLIENT_ID;
  if (value === undefined) delete process.env.GOOGLE_CLIENT_ID;
  else process.env.GOOGLE_CLIENT_ID = value;
  t.after(() => {
    if (previous === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = previous;
  });
};

const login = async (body) => {
  const calls = { users: [], sessions: 0 };
  const handler = createGoogleLoginHandler({
    verifyIdToken: (idToken) => verifyGoogleIdToken(idToken, makeClient()),
    resolveUser: async (identity) => {
      calls.users.push(identity);
      return { _id: "user-1", email: identity.email, type: "customer", isActive: true };
    },
    createSession: async () => {
      calls.sessions += 1;
      return { accessToken: "access", refreshToken: "refresh", sessionId: "session" };
    },
  });
  // asyncHandler does not return its promise, so wait for the response itself.
  const res = await new Promise((resolve, reject) => {
    const response = {
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        resolve(this);
        return this;
      },
    };
    handler({ body }, response, reject);
  });
  return { res, calls };
};

test("a valid Google token logs in with the identity inside the token", async (t) => {
  setClientId(t, CLIENT_ID);
  const { res, calls } = await login({
    idToken: makeToken(),
    email: "victim@example.com",
    googleId: "victim-sub",
  });

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.accessToken, "access");
  assert.deepEqual(calls.users, [
    {
      email: "rahul@example.com",
      name: "Rahul",
      avatar: "https://example.com/rahul.png",
      googleId: "google-sub-1",
      provider: "google",
    },
  ]);
});

test("an email without a Google token cannot log in", async (t) => {
  setClientId(t, CLIENT_ID);
  for (const body of [
    { email: "victim@example.com", googleId: "x" },
    { email: "victim@example.com", idToken: { $ne: null } },
    undefined,
  ]) {
    const { res, calls } = await login(body);
    assert.equal(res.statusCode, 400);
    assert.deepEqual(calls, { users: [], sessions: 0 });
  }
});

test("forged, expired and foreign Google tokens are rejected", async (t) => {
  setClientId(t, CLIENT_ID);
  const badTokens = {
    "not a token": "abc",
    "signed by someone else": makeToken({}, attackerKeys.privateKey),
    "issued for another app": makeToken({ aud: "other.apps.googleusercontent.com" }),
    "wrong issuer": makeToken({ iss: "https://evil.example.com" }),
    expired: makeToken({ iat: now() - 7200, exp: now() - 3600 }),
    "unverified email": makeToken({ email_verified: false }),
    "no email": makeToken({ email: undefined }),
  };

  for (const [label, idToken] of Object.entries(badTokens)) {
    const { res, calls } = await login({ idToken, email: "victim@example.com" });
    assert.equal(res.statusCode, 401, label);
    assert.deepEqual(calls, { users: [], sessions: 0 }, label);
  }
});

test("Google login is refused when GOOGLE_CLIENT_ID is not set", async (t) => {
  setClientId(t, undefined);
  const { res, calls } = await login({ idToken: makeToken() });
  assert.equal(res.statusCode, 503);
  assert.equal(calls.sessions, 0);
});

test("more than one client ID can be allowed", async (t) => {
  setClientId(t, `${CLIENT_ID}, android.apps.googleusercontent.com`);
  const { res } = await login({
    idToken: makeToken({ aud: "android.apps.googleusercontent.com" }),
  });
  assert.equal(res.statusCode, 200);
});

test("a Google outage is reported as unavailable, not as a bad token", async (t) => {
  setClientId(t, CLIENT_ID);
  const client = makeClient();
  client.getFederatedSignonCertsAsync = async () => {
    throw new Error("network down");
  };
  await assert.rejects(verifyGoogleIdToken(makeToken(), client), { statusCode: 503 });
});
