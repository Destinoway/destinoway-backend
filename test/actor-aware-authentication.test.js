import assert from "node:assert/strict";
import test from "node:test";
import { protectCustomer } from "../src/middleware/customerAuth.middleware.js";
import actorAuthRoutes from "../src/modules/internalAuth/internalAuthV2.routes.js";
import User from "../src/modules/user/user.model.js";
import UserActorAssignment from "../src/modules/user/userActorAssignment.model.js";
import {
  generateAccessToken,
  generateEmailVerificationToken,
  generateRefreshToken,
} from "../src/utils/authentication/token.util.js";

const USER_ID = "65a000000000000000000001";
const OTHER_USER_ID = "65a000000000000000000002";
const ACCESS_SECRET = "actor-aware-test-access-secret-over-32-bytes";
const REFRESH_SECRET = "actor-aware-test-refresh-secret-over-32-bytes";
const INTERNAL_TOKEN = "1111111111111111".repeat(4);
const CAB_TOKEN = "2222222222222222".repeat(4);
const JWT_ENV = {
  JWT_SECRET: ACCESS_SECRET,
  JWT_REFRESH_SECRET: REFRESH_SECRET,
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

const setEnv = (t, values) => {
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

const user = (id, overrides = {}) => ({
  _id: id,
  type: "customer",
  isActive: true,
  isMobileVerified: false,
  mobile: null,
  mobileCountryCode: "+91",
  ...overrides,
});

const seedAuthorizationState = (t, { users = [], assignments = [] } = {}) => {
  const userRecords = new Map(
    users.map((record) => [String(record._id), record]),
  );
  const assignmentRecords = new Map(
    assignments.map((record) => [
      `${String(record.userId)}:${record.actorType}`,
      { ...record },
    ]),
  );

  t.mock.method(User, "findById", (id) => ({
    select: async () => userRecords.get(String(id)) ?? null,
  }));
  t.mock.method(UserActorAssignment, "findOne", (filter) => ({
    lean: async () =>
      assignmentRecords.get(`${String(filter.userId)}:${filter.actorType}`) ??
      null,
  }));
  t.mock.method(UserActorAssignment, "find", (filter) => ({
    sort() {
      return this;
    },
    lean: async () =>
      [...assignmentRecords.values()].filter(
        (record) => String(record.userId) === String(filter.userId),
      ),
  }));
  return { users: userRecords, assignments: assignmentRecords };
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

const callActorValidation = async (body, { cabToken, internalToken } = {}) => {
  const route = actorAuthRoutes.stack.find(
    (layer) => layer.route?.path === "/validate-token",
  );
  assert(route, "v2 actor validation route should be registered");
  const req = {
    body,
    get: (name) => {
      const header = name.toLowerCase();
      if (header === "x-cab-service-token") return cabToken;
      if (header === "x-internal-service-token") return internalToken;
      return undefined;
    },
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

const bodyFor = (userId = USER_ID, requestedActor = "captain") => ({
  accessToken: generateAccessToken({ _id: userId }),
  requestedActor,
  requestId: "request-actor-validation-001",
});

const customerAssignment = (userId = USER_ID, status = "active") => ({
  userId,
  actorType: "customer",
  status,
});
const captainAssignment = (userId = USER_ID, status = "active") => ({
  userId,
  actorType: "captain",
  status,
});

test("Customer protected API requires valid access token, active user, and active Customer assignment", async (t) => {
  setEnv(t, JWT_ENV);
  const state = seedAuthorizationState(t, {
    users: [user(USER_ID)],
    assignments: [customerAssignment(USER_ID)],
  });
  const req = {
    headers: {
      authorization: `Bearer ${generateAccessToken({ _id: USER_ID })}`,
    },
  };
  const res = responseStub();
  let passed = false;

  await protectCustomer(req, res, () => {
    passed = true;
  });
  assert.equal(passed, true);
  assert.equal(req.user._id, USER_ID);

  state.assignments.delete(`${USER_ID}:customer`);
  const missing = responseStub();
  await protectCustomer(req, missing, () =>
    assert.fail("missing assignment must be denied"),
  );
  assert.equal(missing.statusCode, 403);
  assert.equal(missing.body.code, "ACTOR_ASSIGNMENT_NOT_FOUND");

  state.assignments.set(
    `${USER_ID}:customer`,
    customerAssignment(USER_ID, "revoked"),
  );
  const revoked = responseStub();
  await protectCustomer(req, revoked, () =>
    assert.fail("revoked assignment must be denied"),
  );
  assert.equal(revoked.body.code, "ACTOR_ASSIGNMENT_REVOKED");
});

test("Captain-only users cannot access Customer APIs; dual actors can and inactive/missing users cannot", async (t) => {
  setEnv(t, JWT_ENV);
  const state = seedAuthorizationState(t, {
    users: [user(USER_ID), user(OTHER_USER_ID, { isActive: false })],
    assignments: [captainAssignment(USER_ID)],
  });
  const captainOnlyRequest = {
    headers: {
      authorization: `Bearer ${generateAccessToken({ _id: USER_ID })}`,
    },
  };
  const captainOnlyResponse = responseStub();
  await protectCustomer(captainOnlyRequest, captainOnlyResponse, () =>
    assert.fail("Captain-only user must be denied"),
  );
  assert.equal(captainOnlyResponse.body.code, "ACTOR_ASSIGNMENT_NOT_FOUND");

  const dualAssignment = customerAssignment(USER_ID);
  state.assignments.set(`${USER_ID}:customer`, dualAssignment);
  const dualResponse = responseStub();
  await protectCustomer(captainOnlyRequest, dualResponse, () => {});
  assert.equal(dualResponse.statusCode, null);

  const inactiveResponse = responseStub();
  await protectCustomer(
    {
      headers: {
        authorization: `Bearer ${generateAccessToken({ _id: OTHER_USER_ID })}`,
      },
    },
    inactiveResponse,
    () => assert.fail("inactive user must be denied"),
  );
  assert.equal(inactiveResponse.statusCode, 403);
  assert.equal(inactiveResponse.body.code, "GLOBAL_ACCOUNT_INACTIVE");

  const missingResponse = responseStub();
  await protectCustomer(
    {
      headers: {
        authorization: `Bearer ${generateAccessToken({ _id: "65a000000000000000000003" })}`,
      },
    },
    missingResponse,
    () => assert.fail("missing user must be denied"),
  );
  assert.equal(missingResponse.statusCode, 404);
  assert.equal(missingResponse.body.code, "GLOBAL_USER_NOT_FOUND");
});

test("v2 Captain validation returns active actor state and permitted actors from Mongo assignments", async (t) => {
  setEnv(t, {
    ...JWT_ENV,
    CAB_INTERNAL_SERVICE_TOKEN: CAB_TOKEN,
    INTERNAL_SERVICE_TOKEN: INTERNAL_TOKEN,
  });
  seedAuthorizationState(t, {
    users: [user(USER_ID)],
    assignments: [customerAssignment(USER_ID), captainAssignment(USER_ID)],
  });

  const result = await callActorValidation(bodyFor(), { cabToken: CAB_TOKEN });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, {
    valid: true,
    identity: {
      globalUserId: USER_ID,
      requestedActor: "captain",
      assignmentStatus: "active",
      accountStatus: "active",
      mobileVerified: false,
      mobileCountryCode: null,
      mobile: null,
    },
    permittedActors: ["customer", "captain"],
  });
});

test("v2 Captain validation does not expose the verified mobile number", async (t) => {
  setEnv(t, {
    ...JWT_ENV,
    CAB_INTERNAL_SERVICE_TOKEN: CAB_TOKEN,
  });
  seedAuthorizationState(t, {
    users: [
      user(USER_ID, {
        isMobileVerified: true,
        mobileCountryCode: "+91",
        mobile: "9876543210",
      }),
    ],
    assignments: [captainAssignment(USER_ID)],
  });

  const result = await callActorValidation(bodyFor(USER_ID, "captain"), {
    cabToken: CAB_TOKEN,
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.identity.mobileVerified, true);
  assert.equal(result.body.identity.mobileCountryCode, null);
  assert.equal(result.body.identity.mobile, null);
});

test("v2 Customer validation returns verified contact details to trusted services", async (t) => {
  setEnv(t, {
    ...JWT_ENV,
    CAB_INTERNAL_SERVICE_TOKEN: CAB_TOKEN,
    INTERNAL_SERVICE_TOKEN: INTERNAL_TOKEN,
  });
  seedAuthorizationState(t, {
    users: [
      user(USER_ID, {
        isMobileVerified: true,
        mobileCountryCode: "+91",
        mobile: "9876543210",
      }),
    ],
    assignments: [customerAssignment(USER_ID)],
  });

  const result = await callActorValidation(bodyFor(USER_ID, "customer"), {
    internalToken: INTERNAL_TOKEN,
  });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.permittedActors, ["customer"]);
  assert.equal(result.body.identity.requestedActor, "customer");
  assert.deepEqual(
    {
      mobileVerified: result.body.identity.mobileVerified,
      mobileCountryCode: result.body.identity.mobileCountryCode,
      mobile: result.body.identity.mobile,
    },
    {
      mobileVerified: true,
      mobileCountryCode: "+91",
      mobile: "9876543210",
    },
  );
});

test("v2 Customer validation also accepts the authenticated Cab service", async (t) => {
  setEnv(t, {
    ...JWT_ENV,
    CAB_INTERNAL_SERVICE_TOKEN: CAB_TOKEN,
  });
  seedAuthorizationState(t, {
    users: [user(USER_ID, { isMobileVerified: true, mobile: "9876543210" })],
    assignments: [customerAssignment(USER_ID)],
  });

  const result = await callActorValidation(bodyFor(USER_ID, "customer"), {
    cabToken: CAB_TOKEN,
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.identity.mobileVerified, true);
});

test("v2 validation rejects missing/revoked actors and inactive or missing global users", async (t) => {
  setEnv(t, { ...JWT_ENV, CAB_INTERNAL_SERVICE_TOKEN: CAB_TOKEN });
  const state = seedAuthorizationState(t, {
    users: [user(USER_ID), user(OTHER_USER_ID, { isActive: false })],
    assignments: [captainAssignment(USER_ID, "revoked")],
  });

  const revoked = await callActorValidation(bodyFor(), { cabToken: CAB_TOKEN });
  assert.equal(revoked.status, 403);
  assert.equal(revoked.body.error.code, "ACTOR_ASSIGNMENT_REVOKED");

  state.assignments.delete(`${USER_ID}:captain`);
  const missingAssignment = await callActorValidation(bodyFor(), {
    cabToken: CAB_TOKEN,
  });
  assert.equal(missingAssignment.status, 403);
  assert.equal(missingAssignment.body.error.code, "ACTOR_ASSIGNMENT_NOT_FOUND");

  const inactive = await callActorValidation(bodyFor(OTHER_USER_ID), {
    cabToken: CAB_TOKEN,
  });
  assert.equal(inactive.status, 403);
  assert.equal(inactive.body.error.code, "GLOBAL_ACCOUNT_INACTIVE");

  const noUser = await callActorValidation(
    bodyFor("65a000000000000000000003"),
    { cabToken: CAB_TOKEN },
  );
  assert.equal(noUser.status, 404);
  assert.equal(noUser.body.error.code, "GLOBAL_USER_NOT_FOUND");
});

test("Captain-only, Customer-only, and dual actor authorization are independently enforced", async (t) => {
  setEnv(t, {
    ...JWT_ENV,
    CAB_INTERNAL_SERVICE_TOKEN: CAB_TOKEN,
    INTERNAL_SERVICE_TOKEN: INTERNAL_TOKEN,
  });
  const state = seedAuthorizationState(t, {
    users: [user(USER_ID), user(OTHER_USER_ID)],
    assignments: [
      customerAssignment(USER_ID),
      captainAssignment(OTHER_USER_ID),
    ],
  });

  const customerOnlyCaptainRequest = await callActorValidation(
    bodyFor(USER_ID, "captain"),
    { cabToken: CAB_TOKEN },
  );
  assert.equal(customerOnlyCaptainRequest.status, 403);
  assert.equal(
    customerOnlyCaptainRequest.body.error.code,
    "ACTOR_ASSIGNMENT_NOT_FOUND",
  );

  const captainOnlyCustomerRequest = await callActorValidation(
    bodyFor(OTHER_USER_ID, "customer"),
    { internalToken: INTERNAL_TOKEN },
  );
  assert.equal(captainOnlyCustomerRequest.status, 403);
  assert.equal(
    captainOnlyCustomerRequest.body.error.code,
    "ACTOR_ASSIGNMENT_NOT_FOUND",
  );

  state.assignments.set(`${USER_ID}:captain`, captainAssignment(USER_ID));
  const dual = await callActorValidation(bodyFor(USER_ID, "captain"), {
    cabToken: CAB_TOKEN,
  });
  assert.deepEqual(dual.body.permittedActors, ["customer", "captain"]);
});

test("Captain revocation immediately blocks the same unexpired JWT without affecting Customer access", async (t) => {
  setEnv(t, {
    ...JWT_ENV,
    CAB_INTERNAL_SERVICE_TOKEN: CAB_TOKEN,
    INTERNAL_SERVICE_TOKEN: INTERNAL_TOKEN,
  });
  const state = seedAuthorizationState(t, {
    users: [user(USER_ID)],
    assignments: [customerAssignment(USER_ID), captainAssignment(USER_ID)],
  });
  const sameToken = generateAccessToken({ _id: USER_ID });
  const captainBody = {
    accessToken: sameToken,
    requestedActor: "captain",
    requestId: "same-jwt-after-revoke",
  };
  assert.equal(
    (await callActorValidation(captainBody, { cabToken: CAB_TOKEN })).status,
    200,
  );

  state.assignments.set(
    `${USER_ID}:captain`,
    captainAssignment(USER_ID, "revoked"),
  );
  const deniedCaptain = await callActorValidation(captainBody, {
    cabToken: CAB_TOKEN,
  });
  assert.equal(deniedCaptain.status, 403);
  assert.equal(deniedCaptain.body.error.code, "ACTOR_ASSIGNMENT_REVOKED");

  const customerBody = { ...captainBody, requestedActor: "customer" };
  const allowedCustomer = await callActorValidation(customerBody, {
    internalToken: INTERNAL_TOKEN,
  });
  assert.equal(allowedCustomer.status, 200);
  assert.deepEqual(allowedCustomer.body.permittedActors, ["customer"]);
  assert.equal(state.users.get(USER_ID).isActive, true);
  assert.equal(state.users.get(USER_ID).type, "customer");
});

test("v2 actor validation rejects refresh/email tokens, malformed body, spoofed identity, and unsupported actors", async (t) => {
  setEnv(t, { ...JWT_ENV, CAB_INTERNAL_SERVICE_TOKEN: CAB_TOKEN });
  seedAuthorizationState(t, {
    users: [user(USER_ID)],
    assignments: [captainAssignment(USER_ID)],
  });

  const refreshRejected = await callActorValidation(
    {
      ...bodyFor(),
      accessToken: generateRefreshToken({ _id: USER_ID }),
    },
    { cabToken: CAB_TOKEN },
  );
  assert.equal(refreshRejected.status, 401);
  assert.equal(refreshRejected.body.error.code, "INVALID_TOKEN_PURPOSE");

  const emailRejected = await callActorValidation(
    {
      ...bodyFor(),
      accessToken: generateEmailVerificationToken({ _id: USER_ID }),
    },
    { cabToken: CAB_TOKEN },
  );
  assert.equal(emailRejected.status, 401);
  assert.equal(emailRejected.body.error.code, "INVALID_TOKEN_PURPOSE");

  const noUserId = await callActorValidation(
    {
      ...bodyFor(),
      globalUserId: OTHER_USER_ID,
    },
    { cabToken: CAB_TOKEN },
  );
  assert.equal(noUserId.status, 400);
  assert.equal(noUserId.body.error.code, "VALIDATION_ERROR");

  const unsupported = await callActorValidation(bodyFor(USER_ID, "admin"), {
    cabToken: CAB_TOKEN,
  });
  assert.equal(unsupported.status, 400);
  assert.equal(unsupported.body.error.code, "UNSUPPORTED_ACTOR");
});

test("trusted service credentials authorize their permitted actors and body claims cannot override them", async (t) => {
  setEnv(t, {
    ...JWT_ENV,
    CAB_INTERNAL_SERVICE_TOKEN: CAB_TOKEN,
    INTERNAL_SERVICE_TOKEN: INTERNAL_TOKEN,
  });
  seedAuthorizationState(t, {
    users: [user(USER_ID)],
    assignments: [customerAssignment(USER_ID), captainAssignment(USER_ID)],
  });

  const userOnly = await callActorValidation(bodyFor(), {});
  assert.equal(userOnly.status, 401);
  assert.equal(userOnly.body.error.code, "INTERNAL_SERVICE_UNAUTHORIZED");

  const generalCredentialForCaptain = await callActorValidation(bodyFor(), {
    internalToken: INTERNAL_TOKEN,
  });
  assert.equal(generalCredentialForCaptain.status, 401);

  const cabCredentialForCustomer = await callActorValidation(
    bodyFor(USER_ID, "customer"),
    { cabToken: CAB_TOKEN },
  );
  assert.equal(cabCredentialForCustomer.status, 200);

  const internalCredentialForCustomer = await callActorValidation(
    bodyFor(USER_ID, "customer"),
    { internalToken: INTERNAL_TOKEN },
  );
  assert.equal(internalCredentialForCustomer.status, 200);

  const bodyOverride = await callActorValidation(
    {
      ...bodyFor(),
      serviceIdentity: "cab-backend",
      globalUserId: OTHER_USER_ID,
    },
    { internalToken: INTERNAL_TOKEN },
  );
  assert.equal(bodyOverride.status, 400);
  assert.equal(bodyOverride.body.error.code, "VALIDATION_ERROR");

  delete process.env.CAB_INTERNAL_SERVICE_TOKEN;
  const missingCabConfig = await callActorValidation(bodyFor(), {
    cabToken: CAB_TOKEN,
  });
  assert.equal(missingCabConfig.status, 503);
  assert.equal(
    missingCabConfig.body.error.code,
    "INTERNAL_SERVICE_CONFIGURATION_ERROR",
  );
});
