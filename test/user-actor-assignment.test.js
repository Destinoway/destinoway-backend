import assert from "node:assert/strict";
import test from "node:test";
import User from "../src/modules/user/user.model.js";
import UserActorAssignment from "../src/modules/user/userActorAssignment.model.js";
import UserActorAssignmentAudit from "../src/modules/user/userActorAssignmentAudit.model.js";
import { findOrCreateAndMergeUser } from "../src/modules/auth/customer-auth/auth.service.js";
import {
  ensureCustomerAssignment,
  getActiveActors,
  getUserActorAssignments,
} from "../src/modules/user/userActorAssignment.service.js";

const USER_ID = "65a000000000000000000001";

const mockAssignmentStore = (t, { initial = [] } = {}) => {
  const assignments = new Map(initial.map((record) => [
    `${record.userId}:${record.actorType}`,
    { ...record },
  ]));
  const audits = new Map();
  let assignmentInsertCount = 0;

  t.mock.method(UserActorAssignment, "updateOne", async (filter, update) => {
    const key = `${filter.userId}:${filter.actorType}`;
    if (!assignments.has(key)) {
      assignments.set(key, { ...update.$setOnInsert });
      assignmentInsertCount += 1;
      return { upsertedCount: 1 };
    }
    return { matchedCount: 1, upsertedCount: 0 };
  });
  t.mock.method(UserActorAssignment, "findOne", async (filter) =>
    assignments.get(`${filter.userId}:${filter.actorType}`) ?? null,
  );
  t.mock.method(UserActorAssignment, "find", (filter) => {
    let result = [...assignments.values()].filter((record) =>
      record.userId.toString() === filter.userId.toString() &&
      (!filter.status || record.status === filter.status),
    );
    const query = {
      sort() { return this; },
      select() { return this; },
      lean: async () => result,
    };
    return query;
  });
  t.mock.method(UserActorAssignmentAudit, "create", async (event) => {
    if (audits.has(event.operationKey)) {
      throw Object.assign(new Error("Duplicate operation key"), { code: 11000 });
    }
    audits.set(event.operationKey, event);
    return event;
  });

  return { assignments, audits, get assignmentInsertCount() { return assignmentInsertCount; } };
};

test("customer assignment is created for new email, mobile, and Google accounts", async (t) => {
  const store = mockAssignmentStore(t);
  t.mock.method(User, "findOne", async () => null);
  t.mock.method(User, "create", async (values) => ({
    ...values,
    _id: USER_ID,
    save: async () => {},
  }));

  for (const input of [
    { email: "new@example.com", provider: "email" },
    { mobile: "9876543210", provider: "otp" },
    { email: "google@example.com", googleId: "google-subject", provider: "google" },
  ]) {
    const user = await findOrCreateAndMergeUser(input);
    assert.equal(user.type, "customer");
    assert.equal(store.assignments.size, 1);
    assert.equal(store.audits.size, 1);
    assert.equal([...store.assignments.values()][0].actorType, "customer");
    assert.equal([...store.assignments.values()][0].status, "active");
  }
});

test("existing customer login ensures the Customer assignment", async (t) => {
  const store = mockAssignmentStore(t);
  const existing = {
    _id: USER_ID,
    type: "customer",
    providers: ["email"],
    isEmailVerified: false,
    save: async () => {},
  };
  t.mock.method(User, "findOne", async () => existing);

  const user = await findOrCreateAndMergeUser({
    email: "existing@example.com",
    provider: "email",
  });

  assert.equal(user, existing);
  assert.equal(store.assignments.size, 1);
  assert.equal(store.audits.size, 1);
});

test("ensureCustomerAssignment is idempotent and concurrent calls create one assignment and audit", async (t) => {
  const store = mockAssignmentStore(t);

  const results = await Promise.all(
    Array.from({ length: 20 }, () => ensureCustomerAssignment(USER_ID)),
  );

  assert.equal(results.length, 20);
  assert.equal(store.assignments.size, 1);
  assert.equal(store.assignmentInsertCount, 1);
  assert.equal(store.audits.size, 1);
  assert.deepEqual(await getActiveActors(USER_ID), ["customer"]);
  assert.equal((await getUserActorAssignments(USER_ID)).length, 1);
});

test("customer login does not reactivate a revoked Captain assignment", async (t) => {
  const store = mockAssignmentStore(t, {
    initial: [{
      userId: USER_ID,
      actorType: "captain",
      status: "revoked",
      grantSource: "cab-backend",
      grantedAt: new Date("2026-01-01T00:00:00Z"),
      revokedAt: new Date("2026-01-02T00:00:00Z"),
    }],
  });
  const existing = {
    _id: USER_ID,
    type: "customer",
    providers: ["email"],
    save: async () => {},
  };
  t.mock.method(User, "findOne", async () => existing);

  await findOrCreateAndMergeUser({
    email: "existing@example.com",
    provider: "email",
  });

  assert.equal(store.assignments.get(`${USER_ID}:captain`).status, "revoked");
  assert.deepEqual(await getActiveActors(USER_ID), ["customer"]);
});

test("non-customer accounts are not assigned Customer through customer auth merge", async (t) => {
  const store = mockAssignmentStore(t);
  const existingStaff = { _id: USER_ID, type: "staff", providers: [], save: async () => {} };
  t.mock.method(User, "findOne", async () => existingStaff);

  await findOrCreateAndMergeUser({ email: "staff@example.com", provider: "email" });
  assert.equal(store.assignments.size, 0);
  assert.equal(store.audits.size, 0);
});

test("invalid user IDs are rejected before assignment writes", async (t) => {
  const store = mockAssignmentStore(t);
  await assert.rejects(ensureCustomerAssignment("not-an-object-id"), /valid user ID/i);
  assert.equal(store.assignments.size, 0);
});
