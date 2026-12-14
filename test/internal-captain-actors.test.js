import assert from "node:assert/strict";
import mongoose from "mongoose";
import test from "node:test";
import User from "../src/modules/user/user.model.js";
import UserActorAssignment from "../src/modules/user/userActorAssignment.model.js";
import UserActorAssignmentAudit from "../src/modules/user/userActorAssignmentAudit.model.js";
import actorRoutes from "../src/modules/internalActors/internalActors.routes.js";

const CAB_TOKEN = "abcdef0123456789".repeat(4);
const OLD_CAB_TOKEN = "0123456789abcdef".repeat(4);
const USER_ID = "65a000000000000000000001";
const OTHER_USER_ID = "65a000000000000000000002";
const previousCabToken = process.env.CAB_INTERNAL_SERVICE_TOKEN;
const previousCabTokenPrevious = process.env.CAB_INTERNAL_SERVICE_TOKEN_PREVIOUS;

const restoreCabToken = () => {
  if (previousCabToken === undefined) delete process.env.CAB_INTERNAL_SERVICE_TOKEN;
  else process.env.CAB_INTERNAL_SERVICE_TOKEN = previousCabToken;
  if (previousCabTokenPrevious === undefined) delete process.env.CAB_INTERNAL_SERVICE_TOKEN_PREVIOUS;
  else process.env.CAB_INTERNAL_SERVICE_TOKEN_PREVIOUS = previousCabTokenPrevious;
};

const responseStub = () => ({
  statusCode: null,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return body; },
});

const callRoute = async (path, body, token) => {
  const route = actorRoutes.stack.find((layer) => layer.route?.path === path);
  assert(route, `route ${path} should be registered`);
  const req = {
    body,
    headers: {},
    get: (name) => name.toLowerCase() === "x-cab-service-token" ? token : undefined,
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

const seedStore = (t, initialUsers = {}) => {
  const users = new Map(Object.entries(initialUsers));
  const assignments = new Map();
  const events = new Map();
  let transactionTail = Promise.resolve();

  t.mock.method(mongoose, "startSession", async () => ({
    withTransaction: async (callback) => {
      let release;
      const prior = transactionTail;
      transactionTail = new Promise((resolve) => { release = resolve; });
      await prior;
      try { return await callback(); }
      finally { release(); }
    },
    endSession: async () => {},
  }));
  t.mock.method(User, "findById", (id) => ({
    select() { return this; },
    session() { return this; },
    lean: async () => users.get(id.toString()) ?? null,
  }));
  t.mock.method(UserActorAssignment, "findOne", (filter) => ({
    session: async () => assignments.get(`${filter.userId}:${filter.actorType}`) ?? null,
  }));
  t.mock.method(UserActorAssignment, "create", async ([record]) => {
    const key = `${record.userId}:${record.actorType}`;
    if (assignments.has(key)) throw Object.assign(new Error("duplicate assignment"), { code: 11000 });
    const document = {
      ...record,
      save: async () => assignments.set(key, document),
    };
    assignments.set(key, document);
    return [document];
  });
  t.mock.method(UserActorAssignmentAudit, "findOne", (filter) => ({
    session() { return this; },
    lean: async () => {
      if (filter.operationKey) return events.get(filter.operationKey) ?? null;
      return [...events.values()].find((event) =>
        event.source === filter.source &&
        event.actorType === filter.actorType &&
        event.action === filter.action &&
        event.reference === filter.reference,
      ) ?? null;
    },
  }));
  t.mock.method(UserActorAssignmentAudit, "create", async ([event]) => {
    if (events.has(event.operationKey)) throw Object.assign(new Error("duplicate event"), { code: 11000 });
    events.set(event.operationKey, { ...event, userId: event.userId.toString() });
    return [event];
  });

  return { users, assignments, events };
};

const grantBody = (overrides = {}) => ({
  globalUserId: USER_ID,
  grantReference: "cab-app-1001",
  operationKey: "grant-operation-001",
  performedBy: "cab-admin-42",
  ...overrides,
});
const revokeBody = (overrides = {}) => ({
  globalUserId: USER_ID,
  revokeReference: "cab-suspension-1001",
  operationKey: "revoke-operation-001",
  performedBy: "cab-admin-42",
  ...overrides,
});

test("trusted Cab service can grant Captain and records one audit event", async (t) => {
  process.env.CAB_INTERNAL_SERVICE_TOKEN = CAB_TOKEN;
  t.after(restoreCabToken);
  const store = seedStore(t, { [USER_ID]: { _id: USER_ID, isActive: true, type: "customer" } });

  const result = await callRoute("/captain/grant", grantBody(), CAB_TOKEN);
  assert.equal(result.status, 201);
  assert.deepEqual(result.body, {
    success: true,
    data: {
      globalUserId: USER_ID,
      actorType: "captain",
      status: "active",
      operationKey: "grant-operation-001",
      replayed: false,
    },
  });
  assert.equal(store.assignments.size, 1);
  assert.equal(store.events.size, 1);
  const assignment = [...store.assignments.values()][0];
  assert.equal(assignment.grantSource, "cab-backend");
  assert.equal(assignment.grantReference, "cab-app-1001");
  assert.equal(assignment.actorType, "captain");
  assert.equal(assignment.status, "active");
});

test("public user credentials, missing Cab credential, and invalid Cab credential are rejected", async (t) => {
  process.env.CAB_INTERNAL_SERVICE_TOKEN = CAB_TOKEN;
  t.after(restoreCabToken);
  seedStore(t, { [USER_ID]: { _id: USER_ID, isActive: true } });

  const body = grantBody();
  assert.deepEqual(await callRoute("/captain/grant", body, undefined), {
    status: 401,
    body: { success: false, error: { code: "INTERNAL_SERVICE_AUTH_FAILED", message: "Trusted service authentication failed" } },
  });
  assert.equal((await callRoute("/captain/grant", body, "wrong")).status, 401);

  delete process.env.CAB_INTERNAL_SERVICE_TOKEN;
  assert.deepEqual(await callRoute("/captain/grant", body, CAB_TOKEN), {
    status: 503,
    body: { success: false, error: { code: "INTERNAL_SERVICE_AUTH_NOT_CONFIGURED", message: "Trusted service authentication is unavailable" } },
  });
});

test("Cab credential rotation accepts the optional previous credential and rejects malformed config", async (t) => {
  process.env.CAB_INTERNAL_SERVICE_TOKEN = CAB_TOKEN;
  process.env.CAB_INTERNAL_SERVICE_TOKEN_PREVIOUS = OLD_CAB_TOKEN;
  t.after(restoreCabToken);
  seedStore(t, { [USER_ID]: { _id: USER_ID, isActive: true } });

  assert.equal((await callRoute("/captain/grant", grantBody(), OLD_CAB_TOKEN)).status, 201);
  process.env.CAB_INTERNAL_SERVICE_TOKEN_PREVIOUS = "bad";
  assert.equal((await callRoute("/captain/grant", grantBody({ operationKey: "grant-operation-002" }), CAB_TOKEN)).status, 503);
});

test("grant rejects malformed IDs, missing users, and inactive global users", async (t) => {
  process.env.CAB_INTERNAL_SERVICE_TOKEN = CAB_TOKEN;
  t.after(restoreCabToken);
  seedStore(t, { [OTHER_USER_ID]: { _id: OTHER_USER_ID, isActive: false } });

  assert.equal((await callRoute("/captain/grant", grantBody({ globalUserId: "bad" }), CAB_TOKEN)).body.error.code, "VALIDATION_ERROR");
  assert.equal((await callRoute("/captain/grant", grantBody(), CAB_TOKEN)).body.error.code, "GLOBAL_USER_NOT_FOUND");
  assert.equal((await callRoute("/captain/grant", grantBody({ globalUserId: OTHER_USER_ID }), CAB_TOKEN)).body.error.code, "GLOBAL_USER_INACTIVE");
});

test("grants are idempotent, reject operation key conflicts, and serialize concurrent calls", async (t) => {
  process.env.CAB_INTERNAL_SERVICE_TOKEN = CAB_TOKEN;
  t.after(restoreCabToken);
  const store = seedStore(t, { [USER_ID]: { _id: USER_ID, isActive: true } });

  const [first, second] = await Promise.all([
    callRoute("/captain/grant", grantBody(), CAB_TOKEN),
    callRoute("/captain/grant", grantBody(), CAB_TOKEN),
  ]);
  assert.equal(first.status, 201);
  assert.equal(second.status, 200);
  assert.equal(second.body.data.replayed, true);
  assert.equal(store.assignments.size, 1);
  assert.equal(store.events.size, 1);

  const conflict = await callRoute(
    "/captain/grant",
    grantBody({ globalUserId: OTHER_USER_ID }),
    CAB_TOKEN,
  );
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.error.code, "IDEMPOTENCY_KEY_CONFLICT");
});

test("a Cab grant reference cannot be reused for another global user", async (t) => {
  process.env.CAB_INTERNAL_SERVICE_TOKEN = CAB_TOKEN;
  t.after(restoreCabToken);
  const store = seedStore(t, {
    [USER_ID]: { _id: USER_ID, isActive: true },
    [OTHER_USER_ID]: { _id: OTHER_USER_ID, isActive: true },
  });

  await callRoute("/captain/grant", grantBody(), CAB_TOKEN);
  const result = await callRoute(
    "/captain/grant",
    grantBody({ globalUserId: OTHER_USER_ID, operationKey: "grant-operation-002" }),
    CAB_TOKEN,
  );
  assert.equal(result.status, 409);
  assert.equal(result.body.error.code, "ACTOR_REFERENCE_CONFLICT");
  assert.equal(store.assignments.size, 1);
});

test("an active or previously revoked Captain cannot be silently reactivated", async (t) => {
  process.env.CAB_INTERNAL_SERVICE_TOKEN = CAB_TOKEN;
  t.after(restoreCabToken);
  seedStore(t, { [USER_ID]: { _id: USER_ID, isActive: true } });

  await callRoute("/captain/grant", grantBody(), CAB_TOKEN);
  const duplicateGrant = await callRoute("/captain/grant", grantBody({ operationKey: "grant-operation-002" }), CAB_TOKEN);
  assert.equal(duplicateGrant.status, 409);
  assert.equal(duplicateGrant.body.error.code, "CAPTAIN_ASSIGNMENT_ALREADY_ACTIVE");

  await callRoute("/captain/revoke", revokeBody(), CAB_TOKEN);
  const sameApproval = await callRoute("/captain/grant", grantBody({ operationKey: "grant-operation-003" }), CAB_TOKEN);
  assert.equal(sameApproval.status, 409);
  assert.equal(sameApproval.body.error.code, "NEW_GRANT_REFERENCE_REQUIRED");

  const newApproval = await callRoute(
    "/captain/grant",
    grantBody({ grantReference: "cab-app-1002", operationKey: "grant-operation-004" }),
    CAB_TOKEN,
  );
  assert.equal(newApproval.status, 201);
  assert.equal(newApproval.body.data.status, "active");
});

test("revoke is idempotent and leaves Customer assignment and global User unchanged", async (t) => {
  process.env.CAB_INTERNAL_SERVICE_TOKEN = CAB_TOKEN;
  t.after(restoreCabToken);
  const customerAssignment = {
    userId: USER_ID,
    actorType: "customer",
    status: "active",
    grantSource: "customer-auth",
  };
  const store = seedStore(t, { [USER_ID]: { _id: USER_ID, isActive: true, type: "customer", role: null } });

  await callRoute("/captain/grant", grantBody(), CAB_TOKEN);
  store.assignments.set(`${USER_ID}:customer`, customerAssignment);
  const revoked = await callRoute("/captain/revoke", revokeBody(), CAB_TOKEN);
  const repeated = await callRoute("/captain/revoke", revokeBody(), CAB_TOKEN);

  assert.equal(revoked.status, 200);
  assert.equal(revoked.body.data.status, "revoked");
  assert.equal(repeated.body.data.replayed, true);
  assert.equal(store.assignments.get(`${USER_ID}:captain`).status, "revoked");
  assert.equal(store.assignments.get(`${USER_ID}:customer`).status, "active");
  assert.equal(store.users.get(USER_ID).isActive, true);
  assert.equal(store.users.get(USER_ID).type, "customer");
});

test("revoking a missing Captain assignment returns not found without an audit event", async (t) => {
  process.env.CAB_INTERNAL_SERVICE_TOKEN = CAB_TOKEN;
  t.after(restoreCabToken);
  const store = seedStore(t, { [USER_ID]: { _id: USER_ID, isActive: true } });

  const result = await callRoute("/captain/revoke", revokeBody(), CAB_TOKEN);
  assert.equal(result.status, 404);
  assert.equal(result.body.error.code, "CAPTAIN_ASSIGNMENT_NOT_FOUND");
  assert.equal(store.events.size, 0);
});

test("unsupported Mongo transactions fail closed without a partial grant", async (t) => {
  process.env.CAB_INTERNAL_SERVICE_TOKEN = CAB_TOKEN;
  t.after(restoreCabToken);
  t.mock.method(mongoose, "startSession", async () => ({
    withTransaction: async () => {
      throw Object.assign(new Error("transactions are not supported"), { code: 20 });
    },
    endSession: async () => {},
  }));

  const result = await callRoute("/captain/grant", grantBody(), CAB_TOKEN);
  assert.equal(result.status, 503);
  assert.equal(result.body.error.code, "ACTOR_ASSIGNMENT_TRANSACTIONS_UNAVAILABLE");
});
