import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import User from "../src/modules/user/user.model.js";
import UserActorAssignment from "../src/modules/user/userActorAssignment.model.js";
import UserActorAssignmentAudit from "../src/modules/user/userActorAssignmentAudit.model.js";
import { findOrCreateAndMergeUser } from "../src/modules/auth/customer-auth/auth.service.js";

const makeUser = (fields) => {
  const user = new User({ type: "customer", isActive: true, ...fields });
  user.save = async function save() {
    return this;
  };
  return user;
};

const mockStore = (t, users) => {
  t.mock.method(User, "findOne", async (filter) => {
    const [[key, value]] = Object.entries(filter);
    return users.find((user) => user[key] === value) ?? null;
  });
  t.mock.method(User, "create", async () => {
    throw new Error("A new user must not be created");
  });
  t.mock.method(UserActorAssignment, "updateOne", async () => ({}));
  t.mock.method(UserActorAssignment, "findOne", async () => ({ status: "revoked" }));
  t.mock.method(UserActorAssignmentAudit, "create", async () => ({}));
};

test("Google login opens the mobile account that owns the email", async (t) => {
  const mobileAccount = makeUser({
    _id: new mongoose.Types.ObjectId(),
    mobile: "9983717422",
    email: "rahul@example.com",
    providers: ["otp", "email"],
    isEmailVerified: true,
  });
  mockStore(t, [mobileAccount]);

  const user = await findOrCreateAndMergeUser({
    email: "Rahul@Example.com",
    googleId: "google-sub-1",
    provider: "google",
  });

  assert.equal(user, mobileAccount);
  assert.equal(user.googleId, "google-sub-1");
  assert.deepEqual([...user.providers], ["otp", "email", "google"]);
});

test("Google login moves a stale googleId link to the account that owns the email", async (t) => {
  const oldGoogleAccount = makeUser({
    _id: new mongoose.Types.ObjectId(),
    email: "changed@example.com",
    googleId: "google-sub-1",
    providers: ["google"],
  });
  const mobileAccount = makeUser({
    _id: new mongoose.Types.ObjectId(),
    mobile: "9983717422",
    email: "rahul@example.com",
    providers: ["otp", "email"],
    isEmailVerified: true,
  });
  mockStore(t, [oldGoogleAccount, mobileAccount]);

  const user = await findOrCreateAndMergeUser({
    email: "rahul@example.com",
    googleId: "google-sub-1",
    provider: "google",
  });

  assert.equal(user, mobileAccount);
  assert.equal(mobileAccount.googleId, "google-sub-1");
  assert.equal(oldGoogleAccount.googleId, undefined);
  assert.deepEqual([...oldGoogleAccount.providers], []);
});

test("Google login keeps the linked account when its email still matches", async (t) => {
  const googleAccount = makeUser({
    _id: new mongoose.Types.ObjectId(),
    email: "rahul@example.com",
    googleId: "google-sub-1",
    providers: ["google"],
  });
  mockStore(t, [googleAccount]);

  const user = await findOrCreateAndMergeUser({
    email: "rahul@example.com",
    googleId: "google-sub-1",
    provider: "google",
  });

  assert.equal(user, googleAccount);
});
