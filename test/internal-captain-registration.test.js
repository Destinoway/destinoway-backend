import assert from "node:assert/strict";
import mongoose from "mongoose";
import test from "node:test";
import { createHash } from "node:crypto";
import User from "../src/modules/user/user.model.js";
import UserActorAssignment from "../src/modules/user/userActorAssignment.model.js";
import CaptainIdentityRegistrationAudit from "../src/modules/internalIdentity/captainIdentityRegistration.model.js";
import MobileVerificationProof from "../src/modules/internalIdentity/mobileVerificationProof.model.js";
import {
  issueCaptainRegistrationMobileProof,
  verifyCaptainRegistrationMobile,
} from "../src/modules/auth/customer-auth/otp/otp.service.js";
import { createOtpVerificationProtection } from "../src/modules/auth/customer-auth/otp/otpVerificationAbuseProtection.js";
import { createOtpAbuseTestStore } from "./helpers/otp-abuse-test-store.js";
import captainIdentityRoutes from "../src/modules/internalIdentity/captainIdentityRegistration.routes.js";

const CAB_TOKEN = "abcdef0123456789".repeat(4);
const USER_ID = "65a000000000000000000001";
const OTHER_USER_ID = "65a000000000000000000002";
const MOBILE_PROOF = "a".repeat(64);

const previousCabToken = process.env.CAB_INTERNAL_SERVICE_TOKEN;
const previousCabTokenPrevious = process.env.CAB_INTERNAL_SERVICE_TOKEN_PREVIOUS;

const restoreCabToken = () => {
  if (previousCabToken === undefined) {
    delete process.env.CAB_INTERNAL_SERVICE_TOKEN;
  } else {
    process.env.CAB_INTERNAL_SERVICE_TOKEN = previousCabToken;
  }
  if (previousCabTokenPrevious === undefined) {
    delete process.env.CAB_INTERNAL_SERVICE_TOKEN_PREVIOUS;
  } else {
    process.env.CAB_INTERNAL_SERVICE_TOKEN_PREVIOUS = previousCabTokenPrevious;
  }
};

const responseStub = () => ({
  statusCode: null,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return body;
  },
});

const callRoute = async (body, token) => {
  const route = captainIdentityRoutes.stack.find(
    (layer) => layer.route?.path === "/captains/register",
  );
  assert(route, "Captain identity registration route should be registered");
  const req = {
    body,
    headers: {},
    get: (name) =>
      name.toLowerCase() === "x-cab-service-token" ? token : undefined,
  };
  const res = responseStub();
  let index = 0;
  const dispatch = async (error) => {
    if (error) throw error;
    const layer = route.route.stack[index++];
    if (!layer) return;
    await layer.handle(req, res, dispatch);
  };
  await dispatch();
  return { status: res.statusCode, body: res.body };
};

const seedStore = (t, initialUsers = []) => {
  const users = new Map(
    initialUsers.map((user) => [user._id.toString(), { ...user }]),
  );
  const events = new Map();
  const assignments = new Map();
  const proofs = new Map();
  proofs.set(
    createHash("sha256").update(MOBILE_PROOF).digest("hex"),
    {
      proofHash: createHash("sha256").update(MOBILE_PROOF).digest("hex"),
      mobileHash: createHash("sha256").update("+919876543210").digest("hex"),
      mobileCountryCode: "+91",
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      consumedAt: null,
      consumedByOperationKey: null,
      save: async () => {},
    },
  );
  let transactionTail = Promise.resolve();

  t.mock.method(mongoose, "startSession", async () => ({
    withTransaction: async (callback) => {
      let release;
      const prior = transactionTail;
      transactionTail = new Promise((resolve) => {
        release = resolve;
      });
      await prior;
      try {
        return await callback();
      } finally {
        release();
      }
    },
    endSession: async () => {},
  }));

  t.mock.method(User, "findOne", (filter) => {
    let found = null;
    for (const user of users.values()) {
      if (
        (!filter.email || user.email === filter.email) &&
        (!filter.mobile || user.mobile === filter.mobile) &&
        (!filter.mobileCountryCode ||
          (user.mobileCountryCode || "+91") === filter.mobileCountryCode)
      ) {
        found = user;
        break;
      }
    }
    if (found) {
      found.save = async () => {
        users.set(found._id.toString(), found);
        delete found.save;
      };
    }
    const query = {
      session() {
        return this;
      },
      then(resolve) {
        return Promise.resolve(found).then(resolve);
      },
    };
    return query;
  });

  t.mock.method(User, "findById", (id) => ({
    select() {
      return this;
    },
    session() {
      return this;
    },
    lean: async () => users.get(id.toString()) ?? null,
  }));

  t.mock.method(User, "create", async ([record]) => {
    for (const user of users.values()) {
      if (
        (record.email && user.email === record.email) ||
        (record.mobile && user.mobile === record.mobile)
      ) {
        throw Object.assign(new Error("duplicate user"), { code: 11000 });
      }
    }
    const created = {
      ...record,
      _id: USER_ID,
      save: async () => {},
    };
    users.set(created._id, created);
    return [created];
  });

  t.mock.method(MobileVerificationProof, "findOne", (filter) => ({
    session() {
      return this;
    },
    then: async (resolve) =>
      resolve(proofs.get(filter.proofHash) ?? null),
  }));

  t.mock.method(MobileVerificationProof, "create", async (record) => {
    const created = { ...record, save: async () => {} };
    proofs.set(record.proofHash, created);
    return created;
  });

  t.mock.method(
    CaptainIdentityRegistrationAudit,
    "findOne",
    (filter) => {
      const query = {
        session() {
          return this;
        },
        lean: async () => {
          if (filter.operationKey) {
            return events.get(filter.operationKey) ?? null;
          }
          return [...events.values()].find(
            (event) =>
              event.source === filter.source &&
              event.applicationReference === filter.applicationReference,
          ) ?? null;
        },
      };
      return query;
    },
  );

  t.mock.method(
    CaptainIdentityRegistrationAudit,
    "create",
    async ([event]) => {
      if (events.has(event.operationKey)) {
        throw Object.assign(new Error("duplicate operation"), { code: 11000 });
      }
      for (const existing of events.values()) {
        if (existing.applicationReference === event.applicationReference &&
            existing.userId.toString() !== event.userId.toString()) {
          throw Object.assign(new Error("duplicate reference"), { code: 11000 });
        }
      }
      events.set(event.operationKey, {
        ...event,
        userId: event.userId,
      });
      return [event];
    },
  );

  t.mock.method(UserActorAssignment, "findOne", async () => {
    throw new Error("Registration must not read or create actor assignments");
  });
  t.mock.method(UserActorAssignment, "create", async () => {
    throw new Error("Registration must not read or create actor assignments");
  });

  return { users, events, assignments };
};

const baseBody = (overrides = {}) => ({
  applicationReference: "cab-app-1001",
  requestKey: "cab-register-001",
  mobileCountryCode: "+91",
  mobile: "9876543210",
  mobileVerificationProof: MOBILE_PROOF,
  ...overrides,
});

test("creates a new Captain-only global identity without actor assignments", async (t) => {
  process.env.CAB_INTERNAL_SERVICE_TOKEN = CAB_TOKEN;
  t.after(restoreCabToken);
  const store = seedStore(t);

  const result = await callRoute(baseBody({ email: "captain@example.com" }), CAB_TOKEN);

  assert.equal(result.status, 201);
  assert.deepEqual(result.body, {
    success: true,
    data: {
      globalUserId: USER_ID,
      identityCreated: true,
      existingIdentity: false,
      actorStatus: "not_assigned",
      applicationReference: "cab-app-1001",
    },
  });
  const created = store.users.get(USER_ID);
  assert.equal(created.type, "customer");
  assert.equal(created.password, undefined);
  assert.equal(created.refreshToken, undefined);
  assert.equal(store.assignments.size, 0);
  assert.equal(store.events.size, 1);
});

test("reuses an existing verified mobile identity", async (t) => {
  process.env.CAB_INTERNAL_SERVICE_TOKEN = CAB_TOKEN;
  t.after(restoreCabToken);
  seedStore(t, [{
    _id: new mongoose.Types.ObjectId(USER_ID),
    mobile: "9876543210",
    mobileCountryCode: "+91",
    isMobileVerified: true,
    isActive: true,
    type: "customer",
  }]);

  const result = await callRoute(baseBody(), CAB_TOKEN);
  assert.equal(result.status, 200);
  assert.equal(result.body.data.globalUserId, USER_ID);
  assert.equal(result.body.data.identityCreated, false);
  assert.equal(result.body.data.existingIdentity, true);
  assert.equal(result.body.data.actorStatus, "not_assigned");
});

test("DEV Captain registration reuses an existing Customer identity and preserves its actor assignment", async (t) => {
  process.env.CAB_INTERNAL_SERVICE_TOKEN = CAB_TOKEN;
  const otpEnvironment = [
    "APP_ENV",
    "DEV_TEST_OTP_ENABLED",
  ];
  const previousOtpEnvironment = Object.fromEntries(
    otpEnvironment.map((key) => [key, process.env[key]]),
  );
  process.env.APP_ENV = "DEV";
  process.env.DEV_TEST_OTP_ENABLED = "true";
  t.after(() => {
    restoreCabToken();
    for (const [key, value] of Object.entries(previousOtpEnvironment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const store = seedStore(t, [{
    _id: new mongoose.Types.ObjectId(USER_ID),
    mobile: "9983717481",
    mobileCountryCode: "+91",
    isMobileVerified: true,
    isActive: true,
    type: "customer",
  }]);
  const customerAssignment = {
    userId: USER_ID,
    actorType: "customer",
    status: "active",
    grantSource: "customer-auth",
  };
  store.assignments.set(`${USER_ID}:customer`, customerAssignment);
  const assignmentBeforeRegistration = [...store.assignments.entries()];
  const verificationProtection = createOtpVerificationProtection({
    store: createOtpAbuseTestStore(),
    policy: {
      maxFailedAttempts: 5,
      maxRequestsPerMobile: 10,
      maxRequestsPerIp: 20,
      windowSeconds: 900,
      lockoutSeconds: 900,
      lockTtlSeconds: 900,
      mockConsumptionTtlSeconds: 900,
      hashSecret: "test-key-material-".padEnd(32, "x"),
    },
  });
  const proof = await verifyCaptainRegistrationMobile(
    "9983717481",
    "123456",
    "+91",
    "203.0.113.10",
    verificationProtection,
  );
  assert.equal(proof.expiresInSeconds, 3600);

  const body = baseBody({
    applicationReference: "existing-customer-captain-app",
    requestKey: "existing-customer-captain-request",
    mobile: "9983717481",
    mobileVerificationProof: proof.mobileVerificationProof,
  });
  const first = await callRoute(body, CAB_TOKEN);
  const retry = await callRoute(body, CAB_TOKEN);

  assert.equal(first.status, 200);
  assert.equal(first.body.data.globalUserId, USER_ID);
  assert.equal(first.body.data.identityCreated, false);
  assert.equal(first.body.data.existingIdentity, true);
  assert.equal(first.body.data.actorStatus, "not_assigned");
  assert.equal(retry.status, 200);
  assert.equal(retry.body.data.globalUserId, USER_ID);
  assert.equal(store.users.size, 1);
  assert.equal(store.events.size, 1);
  assert.equal(store.users.get(USER_ID).type, "customer");
  assert.equal(store.users.get(USER_ID).isMobileVerified, true);
  assert.deepEqual([...store.assignments.entries()], assignmentBeforeRegistration);
  assert.equal(store.assignments.has(`${USER_ID}:captain`), false);
});

test("reuses an existing verified email identity", async (t) => {
  process.env.CAB_INTERNAL_SERVICE_TOKEN = CAB_TOKEN;
  t.after(restoreCabToken);
  seedStore(t, [{
    _id: new mongoose.Types.ObjectId(USER_ID),
    email: "captain@example.com",
    isEmailVerified: true,
    isActive: true,
    type: "customer",
  }]);

  const result = await callRoute(baseBody({
    email: "captain@example.com",
  }), CAB_TOKEN);
  assert.equal(result.status, 200);
  assert.equal(result.body.data.identityCreated, false);
  assert.equal(result.body.data.existingIdentity, true);
});

test("duplicate request replay is idempotent", async (t) => {
  process.env.CAB_INTERNAL_SERVICE_TOKEN = CAB_TOKEN;
  t.after(restoreCabToken);
  const store = seedStore(t);
  const body = baseBody();

  const first = await callRoute(body, CAB_TOKEN);
  const replay = await callRoute(body, CAB_TOKEN);

  assert.equal(first.status, 201);
  assert.equal(replay.status, 200);
  assert.equal(store.events.size, 1);
  assert.equal(replay.body.data.globalUserId, USER_ID);
});

test("concurrent duplicate registration creates one identity and one audit event", async (t) => {
  process.env.CAB_INTERNAL_SERVICE_TOKEN = CAB_TOKEN;
  t.after(restoreCabToken);
  const store = seedStore(t);
  const body = baseBody();

  const [first, second] = await Promise.all([
    callRoute(body, CAB_TOKEN),
    callRoute(body, CAB_TOKEN),
  ]);

  assert.equal(first.status, 201);
  assert.equal(second.status, 200);
  assert.equal(store.users.size, 1);
  assert.equal(store.events.size, 1);
});

test("rejects conflicting email and mobile identities", async (t) => {
  process.env.CAB_INTERNAL_SERVICE_TOKEN = CAB_TOKEN;
  t.after(restoreCabToken);
  seedStore(t, [
    {
      _id: new mongoose.Types.ObjectId(USER_ID),
      email: "captain@example.com",
      isEmailVerified: true,
      isActive: true,
    },
    {
      _id: new mongoose.Types.ObjectId(OTHER_USER_ID),
      mobile: "9876543210",
      mobileCountryCode: "+91",
      isMobileVerified: true,
      isActive: true,
    },
  ]);

  const result = await callRoute(baseBody({ email: "captain@example.com" }), CAB_TOKEN);
  assert.equal(result.status, 409);
  assert.equal(result.body.error.code, "IDENTITY_IDENTIFIER_CONFLICT");
});

test("rejects inactive existing users", async (t) => {
  process.env.CAB_INTERNAL_SERVICE_TOKEN = CAB_TOKEN;
  t.after(restoreCabToken);

  seedStore(t, [{
    _id: new mongoose.Types.ObjectId(USER_ID),
    mobile: "9876543210",
    mobileCountryCode: "+91",
    isMobileVerified: true,
    isActive: false,
  }]);
  let result = await callRoute(baseBody(), CAB_TOKEN);
  assert.equal(result.status, 403);
  assert.equal(result.body.error.code, "GLOBAL_USER_INACTIVE");
});

test("rejects unverified identifier matches", async (t) => {
  process.env.CAB_INTERNAL_SERVICE_TOKEN = CAB_TOKEN;
  t.after(restoreCabToken);
  seedStore(t, [{
    _id: new mongoose.Types.ObjectId(USER_ID),
    mobile: "9876543210",
    mobileCountryCode: "+91",
    isMobileVerified: false,
    isActive: true,
  }]);
  const result = await callRoute(baseBody({ requestKey: "cab-register-002" }), CAB_TOKEN);
  assert.equal(result.status, 409);
  assert.equal(result.body.error.code, "UNVERIFIED_IDENTIFIER_CONFLICT");
});

test("rejects invalid identifiers and unknown fields", async (t) => {
  process.env.CAB_INTERNAL_SERVICE_TOKEN = CAB_TOKEN;
  t.after(restoreCabToken);
  seedStore(t);

  const invalidMobile = await callRoute(baseBody({ mobile: "abc" }), CAB_TOKEN);
  assert.equal(invalidMobile.status, 400);
  assert.equal(invalidMobile.body.error.code, "INVALID_MOBILE");

  const unknown = await callRoute(baseBody({ role: "captain" }), CAB_TOKEN);
  assert.equal(unknown.status, 400);
  assert.equal(unknown.body.error.code, "VALIDATION_ERROR");

  const invalidEmail = await callRoute({
    email: "not-an-email",
    applicationReference: "cab-app-1002",
    requestKey: "cab-register-003",
  }, CAB_TOKEN);
  assert.equal(invalidEmail.status, 400);
  assert.equal(invalidEmail.body.error.code, "VALIDATION_ERROR");
});

test("requires mobile and explicit mobile country code", async (t) => {
  process.env.CAB_INTERNAL_SERVICE_TOKEN = CAB_TOKEN;
  t.after(restoreCabToken);
  seedStore(t);

  const missingMobile = await callRoute(baseBody({
    mobile: undefined,
  }), CAB_TOKEN);
  assert.equal(missingMobile.status, 400);
  assert.equal(missingMobile.body.error.code, "VALIDATION_ERROR");

  const missingCountryCode = await callRoute(baseBody({
    mobileCountryCode: undefined,
  }), CAB_TOKEN);
  assert.equal(missingCountryCode.status, 400);
  assert.equal(missingCountryCode.body.error.code, "VALIDATION_ERROR");

  const result = await callRoute(baseBody(), CAB_TOKEN);
  assert.equal(result.status, 201);
});

test("mounts the exact canonical Captain registration route", async (t) => {
  const route = captainIdentityRoutes.stack.find(
    (layer) => layer.route?.path === "/captains/register",
  );
  assert(route);
  assert.equal(route.route.methods.post, true);

  const { readFile } = await import("node:fs/promises");
  const appSource = await readFile(
    new URL("../src/app.js", import.meta.url),
    "utf8",
  );
  assert.match(
    appSource,
    /app\.use\("\/api\/v1\/internal\/identity", internalIdentityRoutes\)/,
  );
  assert.equal(
    `/api/v1/internal/identity${route.route.path}`,
    "/api/v1/internal/identity/captains/register",
  );
});

test("requires a valid Cab service credential", async (t) => {
  process.env.CAB_INTERNAL_SERVICE_TOKEN = CAB_TOKEN;
  t.after(restoreCabToken);
  seedStore(t);

  assert.deepEqual(await callRoute(baseBody(), undefined), {
    status: 401,
    body: {
      success: false,
      error: {
        code: "INTERNAL_SERVICE_AUTH_FAILED",
        message: "Trusted service authentication failed",
      },
    },
  });
  assert.equal((await callRoute(baseBody(), "wrong")).status, 401);

  delete process.env.CAB_INTERNAL_SERVICE_TOKEN;
  assert.equal((await callRoute(baseBody(), CAB_TOKEN)).status, 503);
});

test("rejects idempotency key reuse for a different registration", async (t) => {
  process.env.CAB_INTERNAL_SERVICE_TOKEN = CAB_TOKEN;
  t.after(restoreCabToken);
  seedStore(t);

  await callRoute(baseBody(), CAB_TOKEN);
  const conflict = await callRoute(baseBody({
    applicationReference: "cab-app-1002",
  }), CAB_TOKEN);

  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.error.code, "IDEMPOTENCY_KEY_CONFLICT");
});

test("requires and validates a mobile verification proof", async (t) => {
  process.env.CAB_INTERNAL_SERVICE_TOKEN = CAB_TOKEN;
  t.after(restoreCabToken);
  seedStore(t);

  const missing = await callRoute(baseBody({
    mobileVerificationProof: undefined,
  }), CAB_TOKEN);
  assert.equal(missing.status, 400);
  assert.equal(missing.body.error.code, "VALIDATION_ERROR");

  const invalid = await callRoute(baseBody({
    mobileVerificationProof: "b".repeat(64),
  }), CAB_TOKEN);
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error.code, "INVALID_OR_EXPIRED_MOBILE_VERIFICATION_PROOF");
});

test("proof replay is rejected for a different operation key", async (t) => {
  process.env.CAB_INTERNAL_SERVICE_TOKEN = CAB_TOKEN;
  t.after(restoreCabToken);
  seedStore(t);

  await callRoute(baseBody(), CAB_TOKEN);
  const reused = await callRoute(baseBody({
    applicationReference: "cab-app-1002",
    requestKey: "cab-register-002",
  }), CAB_TOKEN);

  assert.equal(reused.status, 409);
  assert.equal(reused.body.error.code, "MOBILE_VERIFICATION_PROOF_ALREADY_USED");
});

test("safe replay rejects inactive, deleted, reassigned, and conflicting-email users", async (t) => {
  process.env.CAB_INTERNAL_SERVICE_TOKEN = CAB_TOKEN;
  t.after(restoreCabToken);
  const store = seedStore(t);
  const body = baseBody({ email: "captain@example.com" });

  await callRoute(body, CAB_TOKEN);
  const created = store.users.get(USER_ID);
  created.isActive = false;
  let replay = await callRoute(body, CAB_TOKEN);
  assert.equal(replay.status, 403);
  assert.equal(replay.body.error.code, "GLOBAL_USER_INACTIVE");

  created.isActive = true;
  created.mobile = "9999999999";
  replay = await callRoute(body, CAB_TOKEN);
  assert.equal(replay.status, 409);
  assert.equal(replay.body.error.code, "IDENTIFIER_REASSIGNED");

  created.mobile = "9876543210";
  created.email = "other@example.com";
  replay = await callRoute(body, CAB_TOKEN);
  assert.equal(replay.status, 409);
  assert.equal(replay.body.error.code, "IDENTIFIER_REASSIGNED");

  store.users.delete(USER_ID);
  replay = await callRoute(body, CAB_TOKEN);
  assert.equal(replay.status, 403);
  assert.equal(replay.body.error.code, "GLOBAL_USER_INACTIVE");
});

test("reuses existing Admin or Customer identity without actor assignment changes", async (t) => {
  process.env.CAB_INTERNAL_SERVICE_TOKEN = CAB_TOKEN;
  t.after(restoreCabToken);
  seedStore(t, [{
    _id: new mongoose.Types.ObjectId(USER_ID),
    mobile: "9876543210",
    mobileCountryCode: "+91",
    isMobileVerified: true,
    isActive: true,
    type: "admin",
  }]);

  const result = await callRoute(baseBody(), CAB_TOKEN);
  assert.equal(result.status, 200);
  assert.equal(result.body.data.globalUserId, USER_ID);
  assert.equal(result.body.data.actorStatus, "not_assigned");
});

test("issues a short-lived hashed OTP proof bound to the normalized mobile", async (t) => {
  const store = new Map();
  t.mock.method(MobileVerificationProof, "create", async (record) => {
    store.set(record.proofHash, record);
    return record;
  });

  const issuedAt = Date.now();
  const proof = await issueCaptainRegistrationMobileProof(
    "9876543210",
    "+91",
  );

  assert.match(proof.mobileVerificationProof, /^[a-f\d]{64}$/i);
  assert.equal(proof.expiresInSeconds, 3600);
  const stored = [...store.values()][0];
  assert.ok(stored.expiresAt.getTime() >= issuedAt + 60 * 60 * 1000);
  assert.ok(stored.expiresAt.getTime() <= Date.now() + 60 * 60 * 1000);
  assert.equal(
    stored.mobileHash,
    createHash("sha256").update("+919876543210").digest("hex"),
  );
  assert.equal(stored.mobileCountryCode, "+91");
  assert.equal(stored.consumedAt, undefined);
});
