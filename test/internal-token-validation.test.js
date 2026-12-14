import jwt from "jsonwebtoken";
import assert from "node:assert/strict";
import test from "node:test";
import { protectCustomer } from "../src/middleware/customerAuth.middleware.js";
import { requireInternalService } from "../src/middleware/internalServiceAuth.middleware.js";
import {
  getCustomerProfile,
  validateToken,
} from "../src/modules/internalAuth/internalAuth.controller.js";
import internalAuthRoutes from "../src/modules/internalAuth/internalAuth.routes.js";
import User from "../src/modules/user/user.model.js";
import UserActorAssignment from "../src/modules/user/userActorAssignment.model.js";
import { generateAccessToken } from "../src/utils/authentication/token.util.js";

const JWT_SECRET = "test-access-secret-for-internal-validation";
const JWT_REFRESH_SECRET = "test-refresh-secret-for-internal-validation";
const INTERNAL_SERVICE_TOKEN = "0123456789abcdef".repeat(4);
const JWT_CONFIG = {
  JWT_SECRET,
  JWT_REFRESH_SECRET,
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
const ACTIVE_CUSTOMER_ID = "65a000000000000000000001";
const NOT_FOUND_ID = "65a000000000000000000002";
const INACTIVE_ID = "65a000000000000000000003";
const NON_CUSTOMER_ID = "65a000000000000000000004";
const PROFILE_ID = "65a000000000000000000005";

const mockCustomerAssignments = (t, activeIds) => {
  const active = new Set(activeIds);
  t.mock.method(UserActorAssignment, "findOne", (filter) => ({
    lean: async () => active.has(filter.userId.toString())
      ? { userId: filter.userId, actorType: "customer", status: "active" }
      : null,
  }));
};

const originalEnv = (name) => process.env[name];
const restoreEnv = (name, value) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};
const configureJwt = (t) => {
  const previous = Object.fromEntries(
    Object.keys(JWT_CONFIG).map((name) => [name, originalEnv(name)]),
  );
  Object.assign(process.env, JWT_CONFIG);
  t.after(() => {
    for (const [name, value] of Object.entries(previous)) restoreEnv(name, value);
  });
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

const signAccessToken = (id, options = {}, secret = JWT_SECRET) =>
  jwt.sign({ id }, secret, { algorithm: "HS256", expiresIn: "60m", ...options });

const postValidation = async (body, serviceToken = INTERNAL_SERVICE_TOKEN) => {
  const res = responseStub();
  const req = {
    body,
    get: (name) =>
      name.toLowerCase() === "x-internal-service-token"
        ? serviceToken
        : undefined,
  };
  let authorized = false;
  requireInternalService(req, res, () => {
    authorized = true;
  });
  if (authorized)
    await validateToken(req, res, (error) => {
      throw error;
    });
  return { status: res.statusCode, body: res.body };
};

const postCustomerProfile = async (
  body,
  serviceToken = INTERNAL_SERVICE_TOKEN,
) => {
  const res = responseStub();
  const req = {
    body,
    get: (name) =>
      name.toLowerCase() === "x-internal-service-token"
        ? serviceToken
        : undefined,
  };
  let authorized = false;
  requireInternalService(req, res, () => {
    authorized = true;
  });
  if (authorized)
    await getCustomerProfile(req, res, (error) => {
      throw error;
    });
  return { status: res.statusCode, body: res.body };
};

test("internal token validation enforces service auth, JWT checks, and customer identity", async (t) => {
  configureJwt(t);
  const previousServiceToken = originalEnv("INTERNAL_SERVICE_TOKEN");
  process.env.INTERNAL_SERVICE_TOKEN = INTERNAL_SERVICE_TOKEN;
  t.after(() => {
    restoreEnv("INTERNAL_SERVICE_TOKEN", previousServiceToken);
  });

  const users = {
    [ACTIVE_CUSTOMER_ID]: {
      _id: ACTIVE_CUSTOMER_ID,
      type: "customer",
      isActive: true,
    },
    [INACTIVE_ID]: { _id: INACTIVE_ID, type: "customer", isActive: false },
    [NON_CUSTOMER_ID]: { _id: NON_CUSTOMER_ID, type: "staff", isActive: true },
  };
  t.mock.method(User, "findById", (id) => ({
    select: async () => users[id] ?? null,
  }));
  mockCustomerAssignments(t, [ACTIVE_CUSTOMER_ID]);

  delete process.env.INTERNAL_SERVICE_TOKEN;
  assert.deepEqual(
    await postValidation({ accessToken: "anything" }),
    {
      status: 503,
      body: { valid: false },
    },
    "missing internal credential configuration fails closed",
  );
  process.env.INTERNAL_SERVICE_TOKEN = "short";
  assert.deepEqual(
    await postValidation({ accessToken: "anything" }),
    {
      status: 503,
      body: { valid: false },
    },
    "weak internal credential configuration fails closed",
  );
  process.env.INTERNAL_SERVICE_TOKEN = INTERNAL_SERVICE_TOKEN;

  assert.deepEqual(
    await postValidation({ accessToken: "anything" }, "wrong"),
    {
      status: 401,
      body: { valid: false },
    },
    "invalid service credentials are rejected",
  );
  assert.deepEqual(
    await postValidation({}),
    {
      status: 400,
      body: { valid: false },
    },
    "valid service credentials reach request validation",
  );
  assert.deepEqual(await postValidation({ accessToken: "" }), {
    status: 400,
    body: { valid: false },
  });
  assert.deepEqual(
    await postValidation({ accessToken: signAccessToken(ACTIVE_CUSTOMER_ID), extra: true }),
    { status: 400, body: { valid: false } },
    "unexpected request fields are rejected",
  );
  assert.deepEqual(
    await postValidation({ accessToken: "not-a-jwt" }),
    {
      status: 401,
      body: { valid: false },
    },
    "malformed access tokens are rejected generically",
  );
  assert.deepEqual(
    await postValidation({
      accessToken: signAccessToken(ACTIVE_CUSTOMER_ID, { expiresIn: -1 }),
    }),
    {
      status: 401,
      body: { valid: false },
    },
    "expired access tokens are rejected",
  );
  assert.deepEqual(
    await postValidation({
      accessToken: signAccessToken(
        ACTIVE_CUSTOMER_ID,
        {},
        "different-signing-secret",
      ),
    }),
    {
      status: 401,
      body: { valid: false },
    },
    "invalid signatures are rejected",
  );
  assert.deepEqual(
    await postValidation({
      accessToken: signAccessToken(ACTIVE_CUSTOMER_ID, { algorithm: "HS384" }),
    }),
    { status: 401, body: { valid: false } },
    "algorithms outside the explicit allowlist are rejected",
  );
  assert.deepEqual(
    await postValidation({ accessToken: signAccessToken(NOT_FOUND_ID) }),
    {
      status: 401,
      body: { valid: false },
    },
    "unknown global users are rejected",
  );
  assert.deepEqual(
    await postValidation({ accessToken: signAccessToken(INACTIVE_ID) }),
    {
      status: 401,
      body: { valid: false },
    },
    "inactive users are rejected",
  );
  assert.deepEqual(
    await postValidation({ accessToken: signAccessToken(NON_CUSTOMER_ID) }),
    {
      status: 401,
      body: { valid: false },
    },
    "non-customer users are rejected",
  );

  const valid = await postValidation({
    accessToken: signAccessToken(ACTIVE_CUSTOMER_ID),
  });
  assert.equal(valid.status, 200, JSON.stringify(valid));
  assert.deepEqual(valid.body, {
    valid: true,
    identity: { userId: ACTIVE_CUSTOMER_ID, type: "customer" },
  });
  assert.deepEqual(Object.keys(valid.body.identity).sort(), ["type", "userId"]);
});

test("existing customer access token generation and Bearer middleware remain compatible", async (t) => {
  configureJwt(t);
  t.mock.method(User, "findById", () => ({
    select: async () => ({
      _id: ACTIVE_CUSTOMER_ID,
      type: "customer",
      isActive: true,
    }),
  }));
  mockCustomerAssignments(t, [ACTIVE_CUSTOMER_ID]);

  const accessToken = generateAccessToken({ _id: ACTIVE_CUSTOMER_ID });
  const decoded = jwt.verify(accessToken, JWT_SECRET, {
    algorithms: ["HS256"],
  });
  assert.equal(decoded.id, ACTIVE_CUSTOMER_ID);
  assert.equal(typeof decoded.exp, "number");

  const req = { headers: { authorization: `Bearer ${accessToken}` } };
  const res = responseStub();
  let passed = false;
  await protectCustomer(req, res, () => {
    passed = true;
  });
  assert.equal(passed, true);
  assert.equal(req.user._id, ACTIVE_CUSTOMER_ID);

  const mountedRoute = internalAuthRoutes.stack.find((layer) => layer.route);
  assert.equal(mountedRoute.route.path, "/validate-token");
  assert.equal(mountedRoute.route.methods.post, true);

  const profileRoute = internalAuthRoutes.stack.find(
    (layer) => layer.route?.path === "/customer-profile",
  );
  assert.equal(profileRoute.route.methods.post, true);
  assert.equal(profileRoute.route.stack.length, 2);
  assert.equal(profileRoute.route.stack[0].handle, requireInternalService);
});

test("internal customer profile requires internal service and live customer authentication, and exposes only allowlisted fields", async (t) => {
  configureJwt(t);
  const previousServiceToken = originalEnv("INTERNAL_SERVICE_TOKEN");
  process.env.INTERNAL_SERVICE_TOKEN = INTERNAL_SERVICE_TOKEN;
  t.after(() => {
    restoreEnv("INTERNAL_SERVICE_TOKEN", previousServiceToken);
  });

  const users = {
    [PROFILE_ID]: {
      _id: PROFILE_ID,
      type: "customer",
      isActive: true,
      name: "Asha",
      email: "asha@example.com",
      mobileCountryCode: "+91",
      mobile: "9876543210",
      avatar: null,
      password: "must-not-leak",
      refreshToken: "must-not-leak",
      googleId: "must-not-leak",
      role: "must-not-leak",
      gender: "must-not-leak",
      dateOfBirth: "must-not-leak",
      isEmailVerified: true,
    },
    [INACTIVE_ID]: {
      _id: INACTIVE_ID,
      type: "customer",
      isActive: false,
    },
    [NON_CUSTOMER_ID]: {
      _id: NON_CUSTOMER_ID,
      type: "staff",
      isActive: true,
    },
  };
  const profileProjection =
    "_id type isActive name email mobileCountryCode mobile avatar";
  t.mock.method(User, "findById", (id) => ({
    select: async (fields) => {
      assert.equal(fields, profileProjection);
      return users[id] ?? null;
    },
  }));
  mockCustomerAssignments(t, [PROFILE_ID]);

  const validToken = signAccessToken(PROFILE_ID);
  delete process.env.INTERNAL_SERVICE_TOKEN;
  assert.deepEqual(await postCustomerProfile({ accessToken: validToken }), {
    status: 503,
    body: { valid: false },
  }, "missing internal service credential configuration fails closed");
  process.env.INTERNAL_SERVICE_TOKEN = INTERNAL_SERVICE_TOKEN;
  assert.deepEqual(await postCustomerProfile({ accessToken: validToken }, null), {
    status: 401,
    body: { valid: false },
  }, "missing internal service credentials are rejected");
  assert.deepEqual(await postCustomerProfile({ accessToken: validToken }, "wrong"), {
    status: 401,
    body: { valid: false },
  }, "invalid internal service credentials are rejected");
  assert.deepEqual(await postCustomerProfile({}), {
    status: 400,
    body: { valid: false },
  }, "missing access tokens are rejected");
  assert.deepEqual(await postCustomerProfile({ accessToken: "" }), {
    status: 400,
    body: { valid: false },
  });
  assert.deepEqual(
    await postCustomerProfile({ accessToken: validToken, userId: INACTIVE_ID }),
    { status: 400, body: { valid: false } },
    "user-supplied identity fields are rejected",
  );
  assert.deepEqual(await postCustomerProfile({ accessToken: "not-a-jwt" }), {
    status: 401,
    body: { valid: false },
  }, "invalid access tokens are rejected");
  assert.deepEqual(
    await postCustomerProfile({
      accessToken: signAccessToken(PROFILE_ID, { expiresIn: -1 }),
    }),
    { status: 401, body: { valid: false } },
    "expired access tokens are rejected",
  );
  assert.deepEqual(
    await postCustomerProfile({ accessToken: signAccessToken(INACTIVE_ID) }),
    { status: 401, body: { valid: false } },
    "inactive customers are rejected",
  );
  assert.deepEqual(
    await postCustomerProfile({ accessToken: signAccessToken(NON_CUSTOMER_ID) }),
    { status: 401, body: { valid: false } },
    "non-customer identities are rejected",
  );
  assert.deepEqual(
    await postCustomerProfile({ accessToken: signAccessToken(NOT_FOUND_ID) }),
    { status: 401, body: { valid: false } },
    "deleted or missing users are rejected",
  );

  const result = await postCustomerProfile({ accessToken: validToken });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, {
    success: true,
    message: "Customer profile fetched successfully",
    data: {
      profile: {
        name: "Asha",
        email: "asha@example.com",
        mobileCountryCode: "+91",
        mobile: "9876543210",
        avatar: null,
      },
    },
    meta: null,
  });
  assert.deepEqual(Object.keys(result.body.data.profile).sort(), [
    "avatar",
    "email",
    "mobile",
    "mobileCountryCode",
    "name",
  ]);
});

test("internal customer profile forwards unexpected database failures to the shared error handler", async (t) => {
  configureJwt(t);
  const previousServiceToken = originalEnv("INTERNAL_SERVICE_TOKEN");
  process.env.INTERNAL_SERVICE_TOKEN = INTERNAL_SERVICE_TOKEN;
  t.after(() => {
    restoreEnv("INTERNAL_SERVICE_TOKEN", previousServiceToken);
  });

  const databaseError = new Error("database unavailable");
  t.mock.method(User, "findById", () => ({
    select: async () => {
      throw databaseError;
    },
  }));

  await assert.rejects(
    postCustomerProfile({ accessToken: signAccessToken(PROFILE_ID) }),
    (error) => error === databaseError,
  );
});
