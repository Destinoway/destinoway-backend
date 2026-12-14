import test from "node:test";
import assert from "node:assert/strict";
import { sendOtp, verifyOtp } from "../src/modules/auth/customer-auth/shared/otp/otp.core.js";

const MINUTE = 60 * 1000;
const fail = (email, statusCode = 400) =>
  assert.rejects(verifyOtp("email", email, "0"), { statusCode });

test("five wrong email OTPs lock that email, even for the correct OTP", async () => {
  const otp = await sendOtp("email", "a@example.com");
  for (let i = 0; i < 5; i += 1) await fail("a@example.com");

  await assert.rejects(verifyOtp("email", "a@example.com", otp), { statusCode: 429 });
  await assert.rejects(sendOtp("email", "a@example.com"), { statusCode: 429 });

  const other = await sendOtp("email", "b@example.com");
  assert.equal(await verifyOtp("email", "b@example.com", other), true);
});

test("requesting a new email OTP does not reset the wrong attempts", async () => {
  await sendOtp("email", "c@example.com");
  for (let i = 0; i < 4; i += 1) await fail("c@example.com");
  await sendOtp("email", "c@example.com");
  await fail("c@example.com");
  await fail("c@example.com", 429);
});

test("a correct email OTP works after some wrong ones and clears the count", async () => {
  for (let round = 0; round < 2; round += 1) {
    const otp = await sendOtp("email", "d@example.com");
    for (let i = 0; i < 4; i += 1) await fail("d@example.com");
    assert.equal(await verifyOtp("email", "d@example.com", String(otp)), true);
  }
});

test("the email OTP lock ends after 15 minutes", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  await sendOtp("email", "e@example.com");
  for (let i = 0; i < 5; i += 1) await fail("e@example.com");

  t.mock.timers.tick(14 * MINUTE);
  await fail("e@example.com", 429);
  t.mock.timers.tick(MINUTE);
  const otp = await sendOtp("email", "e@example.com");
  assert.equal(await verifyOtp("email", "e@example.com", otp), true);
});
