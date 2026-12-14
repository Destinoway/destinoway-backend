import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import User from "../src/modules/user/user.model.js";
import { sendOtp } from "../src/modules/auth/customer-auth/shared/otp/otp.core.js";
import { verifyProfileEmail } from "../src/modules/auth/customer-auth/customerProfile/profile.controller.js";
import { updateProfileService } from "../src/modules/auth/customer-auth/customerProfile/profile.service.js";

const makeUser = (fields) => {
  const user = new User({
    _id: new mongoose.Types.ObjectId(),
    type: "customer",
    name: "Rahul",
    mobile: "9876543210",
    providers: ["otp"],
    ...fields,
  });
  user.saves = 0;
  user.save = async function save() {
    this.saves += 1;
    return this;
  };
  return user;
};

const mockUpdates = (t, user) => {
  const updates = [];
  t.mock.method(User, "findById", async () => user);
  t.mock.method(User, "findByIdAndUpdate", async (_id, update) => {
    updates.push(update.$set);
    return user;
  });
  return updates;
};

// asyncHandler does not return its promise, so wait for the response or error.
const verify = (user, body) =>
  new Promise((resolve, reject) => {
    const res = {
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
    verifyProfileEmail({ user: { _id: user._id }, body }, res, reject);
  });

test("profile update refuses an email that was not verified", async (t) => {
  for (const current of ["old@example.com", undefined]) {
    const updates = mockUpdates(t, makeUser({ email: current }));
    await assert.rejects(
      updateProfileService("id", { name: "New", email: "victim@example.com" }),
      { statusCode: 400 },
    );
    assert.equal(updates.length, 0);
    t.mock.restoreAll();
  }
});

test("profile update cannot clear the saved email", async (t) => {
  const updates = mockUpdates(t, makeUser({ email: "old@example.com" }));
  for (const email of ["", null]) {
    await assert.rejects(updateProfileService("id", { email }), { statusCode: 400 });
  }
  assert.equal(updates.length, 0);
});

test("profile update still works when the form sends the saved email back", async (t) => {
  const updates = mockUpdates(t, makeUser({ email: "old@example.com" }));
  await updateProfileService("id", { name: "New", email: " OLD@example.com " });
  assert.deepEqual(updates, [{ name: "New" }]);
});

test("profile update accepts an empty email when none is saved", async (t) => {
  const updates = mockUpdates(t, makeUser({}));
  await updateProfileService("id", { name: "New", email: "" });
  assert.deepEqual(updates, [{ name: "New" }]);
});

test("a correct OTP saves the new email as verified, and the form save then passes", async (t) => {
  const user = makeUser({ email: "old@example.com" });
  mockUpdates(t, user);
  t.mock.method(User, "findOne", async () => null);

  const otp = await sendOtp("email", "new@example.com");
  const res = await verify(user, { email: "New@Example.com", otp: String(otp) });

  assert.equal(res.statusCode, 200);
  assert.equal(user.email, "new@example.com");
  assert.equal(user.isEmailVerified, true);
  await updateProfileService("id", { name: "New", email: "new@example.com" });
});

test("a wrong OTP or an email of another account changes nothing", async (t) => {
  const user = makeUser({ email: "old@example.com" });
  mockUpdates(t, user);
  t.mock.method(User, "findOne", async () => makeUser({ email: "taken@example.com" }));

  const otp = await sendOtp("email", "taken@example.com");
  await assert.rejects(verify(user, { email: "taken@example.com", otp: "1" }), {
    statusCode: 400,
  });
  const res = await verify(user, { email: "taken@example.com", otp: String(otp) });

  assert.equal(res.statusCode, 400);
  assert.equal(user.email, "old@example.com");
  assert.equal(user.saves, 0);
});

test("an email saved earlier without verification can be verified", async (t) => {
  const user = makeUser({ email: "old@example.com", isEmailVerified: false });
  mockUpdates(t, user);
  t.mock.method(User, "findOne", async () => user);

  const otp = await sendOtp("email", "old@example.com");
  const res = await verify(user, { email: "old@example.com", otp: String(otp) });

  assert.equal(res.statusCode, 200);
  assert.equal(user.isEmailVerified, true);
  assert.equal(user.saves, 1);
});
