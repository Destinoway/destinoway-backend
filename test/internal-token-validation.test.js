import jwt from "jsonwebtoken";
import assert from "node:assert/strict";
import test from "node:test";
import { protectCustomer } from "../src/middleware/customerAuth.middleware.js";
import { requireInternalService } from "../src/middleware/internalServiceAuth.middleware.js";
import { validateToken } from "../src/modules/internalAuth/internalAuth.controller.js";
import internalAuthRoutes from "../src/modules/internalAuth/internalAuth.routes.js";
import User from "../src/modules/user/user.model.js";
import { generateAccessToken } from "../src/utils/authentication/token.util.js";

const JWT_SECRET = "test-access-secret-for-internal-validation";
const INTERNAL_SERVICE_TOKEN = "0123456789abcdef".repeat(4);
const ACTIVE_CUSTOMER_ID = "65a000000000000000000001";
const NOT_FOUND_ID = "65a000000000000000000002";
const INACTIVE_ID = "65a000000000000000000003";
const NON_CUSTOMER_ID = "65a000000000000000000004";

const originalEnv = (name) => process.env[name];
const restoreEnv = (name, value) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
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

test("internal token validation enforces service auth, JWT checks, and customer identity", async (t) => {
  const previousJwtSecret = originalEnv("JWT_SECRET");
  const previousServiceToken = originalEnv("INTERNAL_SERVICE_TOKEN");
  process.env.JWT_SECRET = JWT_SECRET;
  process.env.INTERNAL_SERVICE_TOKEN = INTERNAL_SERVICE_TOKEN;
  t.after(() => {
    restoreEnv("JWT_SECRET", previousJwtSecret);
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
  const previousJwtSecret = originalEnv("JWT_SECRET");
  process.env.JWT_SECRET = JWT_SECRET;
  t.after(() => restoreEnv("JWT_SECRET", previousJwtSecret));
  t.mock.method(User, "findById", () => ({
    select: async () => ({
      _id: ACTIVE_CUSTOMER_ID,
      type: "customer",
      isActive: true,
    }),
  }));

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
});
