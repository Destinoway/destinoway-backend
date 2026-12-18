import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import twilio from "twilio";
import {
  createVerifyCaptainRegistrationOTPHandler,
  sendOTP,
} from "../src/modules/auth/customer-auth/otp/otp.controller.js";
import {
  sendOTPService,
  verifyCaptainRegistrationMobile,
  verifyOTPForRequest,
  verifyOTPService,
} from "../src/modules/auth/customer-auth/otp/otp.service.js";
import {
  createOtpVerificationProtection,
  protectOtpVerification,
  readOtpVerificationPolicy,
} from "../src/modules/auth/customer-auth/otp/otpVerificationAbuseProtection.js";
import MobileVerificationProof from "../src/modules/internalIdentity/mobileVerificationProof.model.js";
import { createOtpAbuseTestStore } from "./helpers/otp-abuse-test-store.js";

const DEV_TEST_OTP_ENV = [
  "APP_ENV",
  "DEV_TEST_OTP_ENABLED",
  "DEV_TEST_OTP_CODE",
  "TWILIO_ACCOUNT_SID",
  "TWILIO_AUTH_TOKEN",
  "TWILIO_VERIFY_SERVICE_SID",
  "OTP_ABUSE_HASH_SECRET",
  "OTP_ABUSE_REDIS_SHARED",
  "REDIS_URL",
  "REDIS_HOST",
  "OTP_MAX_FAILED_ATTEMPTS",
  "OTP_MAX_VERIFICATION_REQUESTS_PER_MOBILE",
  "OTP_MAX_VERIFICATION_REQUESTS_PER_IP",
  "OTP_VERIFICATION_RATE_LIMIT_WINDOW_SECONDS",
  "OTP_VERIFICATION_LOCKOUT_SECONDS",
  "OTP_VERIFICATION_LOCK_TTL_SECONDS",
  "OTP_MOCK_OTP_CONSUMPTION_TTL_SECONDS",
];

const setDevTestOtpEnvironment = (t, overrides = {}) => {
  const previous = Object.fromEntries(
    DEV_TEST_OTP_ENV.map((key) => [key, process.env[key]]),
  );
  const values = {
    APP_ENV: "DEV",
    DEV_TEST_OTP_ENABLED: "true",
    DEV_TEST_OTP_CODE: "998371",
    TWILIO_ACCOUNT_SID: `AC${"a".repeat(32)}`,
    TWILIO_AUTH_TOKEN: "test-token",
    TWILIO_VERIFY_SERVICE_SID: `VA${"b".repeat(32)}`,
    OTP_ABUSE_HASH_SECRET: "test-key-material-".padEnd(32, "x"),
    OTP_ABUSE_REDIS_SHARED: "false",
    REDIS_URL: undefined,
    REDIS_HOST: undefined,
    OTP_MAX_FAILED_ATTEMPTS: undefined,
    OTP_MAX_VERIFICATION_REQUESTS_PER_MOBILE: undefined,
    OTP_MAX_VERIFICATION_REQUESTS_PER_IP: undefined,
    OTP_VERIFICATION_RATE_LIMIT_WINDOW_SECONDS: undefined,
    OTP_VERIFICATION_LOCKOUT_SECONDS: undefined,
    OTP_VERIFICATION_LOCK_TTL_SECONDS: undefined,
    OTP_MOCK_OTP_CONSUMPTION_TTL_SECONDS: undefined,
    ...overrides,
  };

  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }

  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
};

const mockTwilioRequests = (t, respond) => {
  const requests = [];
  t.mock.method(twilio.Twilio.prototype, "request", async (options) => {
    requests.push(options);
    return respond(options);
  });
  return requests;
};

const twilioApprovalForCode =
  (approvedCode = "123456") =>
  (options) => ({
    statusCode: 200,
    body: {
      status: options.data.Code === approvedCode ? "approved" : "pending",
    },
  });

const createProtection = ({
  store = createOtpAbuseTestStore(),
  now = Date.now,
  policy = {},
} = {}) =>
  createOtpVerificationProtection({
    store,
    now,
    policy: {
      maxFailedAttempts: 5,
      maxRequestsPerMobile: 10,
      maxRequestsPerIp: 20,
      windowSeconds: 900,
      lockoutSeconds: 900,
      lockTtlSeconds: 900,
      mockConsumptionTtlSeconds: 900,
      hashSecret: "test-key-material-".padEnd(32, "x"),
      ...policy,
    },
  });

const verify = (
  protection,
  mobile,
  code,
  countryCode = "+91",
  ip = "203.0.113.10",
) => verifyOTPService(mobile, code, countryCode, ip, protection);

test("DEV OTP send preserves the existing success response without returning the code", async (t) => {
  setDevTestOtpEnvironment(t);
  const requests = mockTwilioRequests(t, twilioApprovalForCode());
  const response = await new Promise((resolve, reject) => {
    sendOTP(
      {
        body: { mobile: "9876543210", mobileCountryCode: "+91" },
      },
      {
        status(statusCode) {
          this.statusCode = statusCode;
          return this;
        },
        json(body) {
          resolve({ status: this.statusCode, body });
          return body;
        },
      },
      reject,
    );
  });

  assert.deepEqual(response, {
    status: 200,
    body: {
      success: true,
      message: "OTP sent successfully",
      data: null,
      meta: null,
    },
  });
  assert.equal(JSON.stringify(response.body).includes("123456"), false);
  assert.equal(requests.length, 0);
});

test("DEV mobile send skips Twilio for any number and does not expose the test OTP", async (t) => {
  setDevTestOtpEnvironment(t);
  const requests = mockTwilioRequests(t, twilioApprovalForCode());

  const result = await sendOTPService("9876543211", "+91");

  assert.deepEqual(result, { status: "pending" });
  assert.equal(JSON.stringify(result).includes("123456"), false);
  assert.equal(requests.length, 0);
});

test("DEV fixed OTP succeeds once for any valid mobile", async (t) => {
  setDevTestOtpEnvironment(t);
  const protection = createProtection();
  const requests = mockTwilioRequests(t, twilioApprovalForCode());

  await verify(protection, "9876543211", "123456");
  await assert.rejects(verify(protection, "9876543211", "123456"), {
    statusCode: 400,
  });

  assert.equal(requests.length, 0);
});

test("consumed mock OTP becomes usable again only after its configured expiry", async (t) => {
  setDevTestOtpEnvironment(t);
  let now = 1_000_000;
  const protection = createProtection({
    store: createOtpAbuseTestStore(() => now),
    now: () => now,
    policy: {
      lockoutSeconds: 10,
      lockTtlSeconds: 60,
      mockConsumptionTtlSeconds: 10,
    },
  });
  const requests = mockTwilioRequests(t, twilioApprovalForCode());

  await verify(protection, "9876543210", "123456");
  await assert.rejects(verify(protection, "9876543210", "123456"), {
    statusCode: 400,
  });
  now += 10_001;
  await verify(protection, "9876543210", "123456");
  assert.equal(requests.length, 0);
});

test("wrong DEV test OTP continues through Twilio verification", async (t) => {
  setDevTestOtpEnvironment(t);
  const protection = createProtection();
  const requests = mockTwilioRequests(t, twilioApprovalForCode("654321"));

  await assert.rejects(verify(protection, "9876543210", "000000"), {
    statusCode: 400,
  });

  assert.equal(requests.length, 1);
  assert.equal(requests[0].data.To, "+919876543210");
});

test("disabled test OTP configuration does not intercept Twilio verification", async (t) => {
  setDevTestOtpEnvironment(t, { DEV_TEST_OTP_ENABLED: "false" });
  const protection = createProtection();
  const requests = mockTwilioRequests(t, twilioApprovalForCode());

  await assert.rejects(verify(protection, "9876543210", "000000"), {
    statusCode: 400,
  });

  assert.equal(requests.length, 1);
});

test("DEV OTP ignores the legacy configurable code and always uses the fixed code", async (t) => {
  setDevTestOtpEnvironment(t, { DEV_TEST_OTP_CODE: "998371" });
  const protection = createProtection();
  const requests = mockTwilioRequests(t, twilioApprovalForCode());

  await verify(protection, "9876543210", "123456");
  await assert.rejects(verify(protection, "9876543211", "998371"), {
    statusCode: 400,
  });
  assert.equal(requests.length, 1);
});

test("enabled test OTP rejects UAT, production, and unknown application environments", async (t) => {
  setDevTestOtpEnvironment(t, { APP_ENV: "UAT" });
  const protection = createProtection();
  const requests = mockTwilioRequests(t, twilioApprovalForCode());

  for (const environment of [
    "UAT",
    "PRODUCTION",
    "STAGING",
    "development",
    undefined,
  ]) {
    if (environment === undefined) delete process.env.APP_ENV;
    else process.env.APP_ENV = environment;
    await assert.rejects(verify(protection, "9876543210", "123456"), {
      statusCode: 503,
    });
    await assert.rejects(sendOTPService("9876543210", "+91"), {
      statusCode: 503,
    });
  }

  assert.equal(requests.length, 0);
});

test("Twilio rate-limit rejection remains enforced for non-test verification", async (t) => {
  setDevTestOtpEnvironment(t, { DEV_TEST_OTP_ENABLED: "false" });
  const protection = createProtection({ policy: { maxFailedAttempts: 1 } });
  const requests = mockTwilioRequests(t, async () => {
    if (requests.length === 1) {
      throw Object.assign(new Error("rate limited"), { status: 429 });
    }
    return { statusCode: 200, body: { status: "approved" } };
  });

  await assert.rejects(verify(protection, "9876543210", "000000"), {
    statusCode: 429,
  });
  await verify(protection, "9876543210", "123456");
  assert.equal(requests.length, 2);
});

test("Captain registration fixed OTP issues the mobile-bound proof and a captain session", async (t) => {
  setDevTestOtpEnvironment(t);
  const protection = createProtection();
  const requests = mockTwilioRequests(t, () => {
    throw new Error("Fixed OTP verification should not call Twilio");
  });
  let storedProof;
  t.mock.method(MobileVerificationProof, "create", async (record) => {
    storedProof = record;
    return record;
  });

  const logCalls = [];
  for (const method of ["log", "info", "warn", "error"]) {
    t.mock.method(console, method, (...args) => logCalls.push(args));
  }

  let observedIp;
  let resolvedIdentity;
  let sessionRequest;
  const captainUser = {
    _id: "64b7f0f0f0f0f0f0f0f0f0f0",
    mobile: "9876543210",
    mobileCountryCode: "+91",
    name: "Existing Captain",
    email: "captain@example.com",
    dateOfBirth: new Date("1990-01-15"),
    gender: "male",
    city: "Jaipur",
    state: "Rajasthan",
    isActive: true,
  };
  const handler = createVerifyCaptainRegistrationOTPHandler(
    (mobile, otp, countryCode, ip) => {
      observedIp = ip;
      return verifyCaptainRegistrationMobile(
        mobile,
        otp,
        countryCode,
        ip,
        protection,
      );
    },
    async (mobile, countryCode) => {
      resolvedIdentity = { mobile, countryCode };
      return { user: captainUser, created: false };
    },
    async (user, clientType) => {
      sessionRequest = { userId: user._id, clientType };
      return {
        accessToken: "captain-access-token",
        refreshToken: "captain-refresh-token",
        sessionId: "captain-session-id",
      };
    },
  );
  const result = await new Promise((resolve, reject) => {
    const res = {
      statusCode: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        resolve({ status: this.statusCode, body });
        return body;
      },
    };

    handler(
      {
        ip: "203.0.113.10",
        headers: { "x-forwarded-for": "198.51.100.10" },
        body: {
          mobile: "9876543210",
          mobileCountryCode: "+91",
          otp: "123456",
        },
      },
      res,
      reject,
    );
  });

  assert.equal(result.status, 200);
  assert.equal(result.body.data.expiresInSeconds, 3600);
  assert.equal(observedIp, "203.0.113.10");
  assert.match(result.body.data.mobileVerificationProof, /^[a-f\d]{64}$/i);
  assert.equal(JSON.stringify(result.body).includes("123456"), false);
  assert.equal(
    storedProof.mobileHash,
    createHash("sha256").update("+919876543210").digest("hex"),
  );
  assert.equal(storedProof.mobileCountryCode, "+91");
  assert.deepEqual(resolvedIdentity, {
    mobile: "9876543210",
    countryCode: "+91",
  });
  assert.deepEqual(sessionRequest, {
    userId: captainUser._id,
    clientType: "captain_app",
  });
  assert.equal(result.body.data.globalUserId, captainUser._id);
  assert.equal(result.body.data.existingUser, true);
  assert.equal(result.body.data.gender, "male");
  assert.equal(result.body.data.city, "Jaipur");
  assert.equal(result.body.data.state, "Rajasthan");
  assert.equal(result.body.data.avatar, null);
  assert.equal(result.body.data.isEmailVerified, false);
  assert.equal(result.body.data.name, "Existing Captain");
  assert.equal(result.body.data.email, "captain@example.com");
  assert.deepEqual(result.body.data.dateOfBirth, captainUser.dateOfBirth);
  assert.equal(result.body.data.accessToken, "captain-access-token");
  assert.equal(result.body.data.refreshToken, "captain-refresh-token");
  assert.equal(result.body.data.sessionId, "captain-session-id");
  assert.equal(requests.length, 0);
  assert.deepEqual(logCalls, []);
});

test("Captain registration OTP does not issue a session for a revoked Customer assignment", async (t) => {
  setDevTestOtpEnvironment(t);
  const handler = createVerifyCaptainRegistrationOTPHandler(
    async () => ({
      mobileVerificationProof: "verified-proof",
      expiresInSeconds: 3600,
    }),
    async () => ({
      user: {
        _id: "64b7f0f0f0f0f0f0f0f0f0f0",
        isActive: true,
      },
      created: false,
      customerAssignmentActive: false,
    }),
    async () => assert.fail("A session must not be issued for a revoked assignment"),
  );
  const result = await new Promise((resolve, reject) => {
    const res = {
      statusCode: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        resolve({ status: this.statusCode, body });
        return body;
      },
    };

    handler(
      {
        ip: "203.0.113.10",
        headers: {},
        body: {
          mobile: "9876543210",
          mobileCountryCode: "+91",
          otp: "998371",
        },
      },
      res,
      reject,
    );
  });

  assert.equal(result.status, 403);
  assert.equal(result.body.success, false);
});

test("per-mobile verification request limit uses a normalized mobile", async (t) => {
  setDevTestOtpEnvironment(t, { DEV_TEST_OTP_ENABLED: "false" });
  const protection = createProtection({
    policy: { maxRequestsPerMobile: 1 },
  });
  const requests = mockTwilioRequests(t, twilioApprovalForCode());

  await assert.rejects(verify(protection, "9876543210", "000000"), {
    statusCode: 400,
  });
  await assert.rejects(verify(protection, "+91 (987) 654-3210", "123456"), {
    statusCode: 429,
  });
  assert.equal(requests.length, 1);
});

test("per-IP request limit applies across mobile numbers", async (t) => {
  setDevTestOtpEnvironment(t, { DEV_TEST_OTP_ENABLED: "false" });
  const protection = createProtection({
    policy: { maxRequestsPerIp: 2 },
  });
  const requests = mockTwilioRequests(t, twilioApprovalForCode());

  await verify(protection, "9876543210", "123456", "+91", "2001:db8::1");
  await verify(
    protection,
    "9876543211",
    "123456",
    "+91",
    "2001:0db8:0:0:0:0:0:1",
  );
  await assert.rejects(
    verify(protection, "9876543212", "123456", "+91", "2001:0db8:0:0:0:0:0:1"),
    { statusCode: 429 },
  );
  assert.equal(requests.length, 2);
});

test("isolated mock load exercise accepts the configured DEV test volume", async (t) => {
  setDevTestOtpEnvironment(t, { DEV_TEST_OTP_ENABLED: "false" });
  const requestsPerMobile = createProtection({
    policy: {
      maxRequestsPerMobile: 50,
      maxRequestsPerIp: 100,
    },
  });
  const mobileRequests = mockTwilioRequests(t, twilioApprovalForCode("123456"));

  for (let attempt = 0; attempt < 50; attempt += 1) {
    await verify(requestsPerMobile, "9876543210", "123456");
  }
  await assert.rejects(verify(requestsPerMobile, "9876543210", "123456"), {
    statusCode: 429,
  });
  assert.equal(mobileRequests.length, 50);

  const requestsPerIp = createProtection({
    policy: {
      maxRequestsPerMobile: 50,
      maxRequestsPerIp: 100,
    },
  });
  const ipRequests = mockTwilioRequests(t, twilioApprovalForCode("123456"));
  const clientIp = "203.0.113.11";

  for (let attempt = 0; attempt < 100; attempt += 1) {
    await verify(
      requestsPerIp,
      String(9876543000 + attempt),
      "123456",
      "+91",
      clientIp,
    );
  }
  await assert.rejects(
    verify(requestsPerIp, "9876543100", "123456", "+91", clientIp),
    { statusCode: 429 },
  );
  assert.equal(ipRequests.length, 100);
});

test("per-IP request limit is shared by mock and Twilio verification", async (t) => {
  setDevTestOtpEnvironment(t);
  const protection = createProtection({ policy: { maxRequestsPerIp: 1 } });
  const requests = mockTwilioRequests(t, twilioApprovalForCode());

  await verify(protection, "9876543210", "123456");
  await assert.rejects(verify(protection, "9876543211", "654321"), {
    statusCode: 429,
  });
  assert.equal(requests.length, 0);
});

test("customer login and profile verification use Express's trusted client IP", async (t) => {
  setDevTestOtpEnvironment(t, { DEV_TEST_OTP_ENABLED: "false" });
  const protection = createProtection({ policy: { maxRequestsPerIp: 1 } });
  const requests = mockTwilioRequests(t, twilioApprovalForCode());
  const request = {
    ip: "203.0.113.10",
    headers: { "x-forwarded-for": "198.51.100.10" },
  };

  await verifyOTPForRequest(request, "9876543210", "123456", "+91", protection);
  await assert.rejects(
    verifyOTPForRequest(request, "9876543211", "123456", "+91", protection),
    { statusCode: 429 },
  );
  assert.equal(requests.length, 1);
});

test("failed attempts trigger temporary lockout which expires", async (t) => {
  setDevTestOtpEnvironment(t, { DEV_TEST_OTP_ENABLED: "false" });
  let now = 1_000_000;
  const protection = createProtection({
    store: createOtpAbuseTestStore(() => now),
    now: () => now,
    policy: {
      maxFailedAttempts: 2,
      lockoutSeconds: 10,
      lockTtlSeconds: 10,
    },
  });
  const requests = mockTwilioRequests(t, twilioApprovalForCode());

  for (let attempt = 0; attempt < 2; attempt += 1) {
    await assert.rejects(verify(protection, "9876543210", "000000"), {
      statusCode: 400,
    });
  }
  await assert.rejects(verify(protection, "9876543210", "123456"), {
    statusCode: 429,
  });

  now += 10_001;
  await verify(protection, "9876543210", "123456");
  assert.equal(requests.length, 3);
});

test("successful verification clears failed-attempt counters", async (t) => {
  setDevTestOtpEnvironment(t, { DEV_TEST_OTP_ENABLED: "false" });
  const protection = createProtection({
    policy: { maxFailedAttempts: 2 },
  });
  const requests = mockTwilioRequests(t, twilioApprovalForCode());

  await assert.rejects(verify(protection, "9876543210", "000000"), {
    statusCode: 400,
  });
  await verify(protection, "9876543210", "123456");
  await assert.rejects(verify(protection, "9876543210", "000000"), {
    statusCode: 400,
  });
  await assert.rejects(verify(protection, "9876543210", "000000"), {
    statusCode: 400,
  });
  await assert.rejects(verify(protection, "9876543210", "000000"), {
    statusCode: 429,
  });
  assert.equal(requests.length, 4);
});

test("concurrent fixed OTP checks only allow one successful consumption", async (t) => {
  setDevTestOtpEnvironment(t);
  const protection = createProtection();
  const requests = mockTwilioRequests(t, () => {
    throw new Error("Mock OTP must not call Twilio");
  });

  const results = await Promise.allSettled([
    verify(protection, "9876543210", "123456"),
    verify(protection, "9876543210", "123456"),
  ]);
  assert.equal(
    results.filter((result) => result.status === "fulfilled").length,
    1,
  );
  assert.equal(
    results.filter(
      (result) =>
        result.status === "rejected" && result.reason.statusCode === 429,
    ).length,
    1,
  );
  assert.equal(requests.length, 0);
});

test("per-mobile verification lease prevents concurrent failed-attempt bypass", async (t) => {
  setDevTestOtpEnvironment(t, { DEV_TEST_OTP_ENABLED: "false" });
  const protection = createProtection({
    policy: { maxFailedAttempts: 2 },
  });
  const requests = mockTwilioRequests(t, twilioApprovalForCode());

  await assert.rejects(verify(protection, "9876543210", "000000"), {
    statusCode: 400,
  });
  const simultaneous = await Promise.allSettled(
    Array.from({ length: 5 }, () => verify(protection, "9876543210", "000000")),
  );
  assert.equal(requests.length, 2);
  assert.equal(
    simultaneous.filter(
      (result) =>
        result.status === "rejected" && result.reason.statusCode === 429,
    ).length,
    4,
  );
  await assert.rejects(verify(protection, "9876543210", "123456"), {
    statusCode: 429,
  });
});

test("failed Captain registration verification never issues a proof", async (t) => {
  setDevTestOtpEnvironment(t);
  const protection = createProtection();
  mockTwilioRequests(t, twilioApprovalForCode());
  let proofCount = 0;
  t.mock.method(MobileVerificationProof, "create", async () => {
    proofCount += 1;
    return {};
  });
  await assert.rejects(
    verifyCaptainRegistrationMobile(
      "9876543210",
      "000000",
      "+91",
      "203.0.113.10",
      protection,
    ),
    { statusCode: 400 },
  );
  assert.equal(proofCount, 0);
});

test("invalid limits and shared-store failures fail closed", async (t) => {
  setDevTestOtpEnvironment(t, {
    OTP_MAX_FAILED_ATTEMPTS: "-1",
  });
  assert.throws(() => readOtpVerificationPolicy(), { statusCode: 503 });

  delete process.env.OTP_MAX_FAILED_ATTEMPTS;
  process.env.OTP_VERIFICATION_LOCK_TTL_SECONDS = "59";
  assert.throws(() => readOtpVerificationPolicy(), { statusCode: 503 });
  delete process.env.OTP_VERIFICATION_LOCK_TTL_SECONDS;
  process.env.OTP_ABUSE_REDIS_SHARED = "false";
  const requests = mockTwilioRequests(t, twilioApprovalForCode());
  await assert.rejects(
    verifyOTPService(
      "9876543210",
      "123456",
      "+91",
      "203.0.113.10",
      protectOtpVerification,
    ),
    { statusCode: 503 },
  );
  assert.equal(requests.length, 0);

  const brokenStore = createOtpAbuseTestStore();
  brokenStore.begin = async () => {
    throw new Error("storage unavailable");
  };
  const brokenProtection = createProtection({ store: brokenStore });
  await assert.rejects(verify(brokenProtection, "9876543210", "123456"), {
    statusCode: 503,
  });
  assert.equal(requests.length, 0);
});
