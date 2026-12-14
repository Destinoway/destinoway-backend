import assert from "node:assert/strict";
import test from "node:test";
import {
  createOtpVerificationProtection,
  createRedisStore,
  getRedisClient,
  readOtpVerificationPolicy,
} from "../src/modules/auth/customer-auth/otp/otpVerificationAbuseProtection.js";

const protectionEnvironment = [
  "OTP_ABUSE_REDIS_SHARED",
  "OTP_ABUSE_HASH_SECRET",
];

test("OTP protection reuses the configured Redis client and fails closed", async (t) => {
  const previousEnvironment = Object.fromEntries(
    protectionEnvironment.map((key) => [key, process.env[key]]),
  );
  t.after(() => {
    for (const [key, value] of Object.entries(previousEnvironment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  process.env.OTP_ABUSE_REDIS_SHARED = "true";
  process.env.OTP_ABUSE_HASH_SECRET = "test-hash-secret-material-123456";
  const validSecret = process.env.OTP_ABUSE_HASH_SECRET;
  process.env.OTP_ABUSE_HASH_SECRET = "too-short";
  assert.throws(() => readOtpVerificationPolicy(), { statusCode: 503 });
  process.env.OTP_ABUSE_HASH_SECRET = validSecret;

  const calls = [];
  let ready = true;
  let connectCalls = 0;
  let moduleLoads = 0;
  const redisClient = {
    get isReady() {
      return ready;
    },
    async connect() {
      connectCalls += 1;
    },
    async eval(script, options) {
      calls.push({ client: this, script, options });
      if (script.includes("local serverTime")) return ["ok"];
      if (script.includes("local consumed = redis.call")) return ["ok"];
      if (script.includes("local failures = redis.call")) return ["failed"];
      if (script.includes('redis.call("GET", KEYS[1])')) return [1];
      return ["ok"];
    },
  };
  const loadRedisModule = async () => {
    moduleLoads += 1;
    return { default: redisClient };
  };

  const client = await getRedisClient(loadRedisModule);
  assert.equal(client, redisClient);
  assert.equal(moduleLoads, 1);
  assert.equal(connectCalls, 0);

  const policy = {
    maxFailedAttempts: 5,
    maxRequestsPerMobile: 10,
    maxRequestsPerIp: 20,
    windowSeconds: 900,
    lockoutSeconds: 900,
    lockTtlSeconds: 900,
    mockConsumptionTtlSeconds: 900,
    hashSecret: process.env.OTP_ABUSE_HASH_SECRET,
  };
  const protect = createOtpVerificationProtection({
    store: createRedisStore(client),
    policy,
  });
  const verification = {
    mobile: "+919876543210",
    clientIp: "203.0.113.10",
    mockCandidate: false,
  };

  await protect({
    ...verification,
    verify: async () => true,
  });
  await assert.rejects(
    protect({
      ...verification,
      verify: async () => {
        throw Object.assign(new Error("invalid"), { statusCode: 400 });
      },
    }),
    { statusCode: 400 },
  );
  await assert.rejects(
    protect({
      ...verification,
      verify: async () => {
        throw Object.assign(new Error("provider rate limited"), {
          statusCode: 429,
        });
      },
    }),
    { statusCode: 429 },
  );

  assert.ok(calls.length >= 5);
  assert.ok(calls.every(({ client: evaluatedClient }) => evaluatedClient === client));
  assert.ok(
    calls.every(
      ({ options }) =>
        Array.isArray(options.keys) &&
        Array.isArray(options.arguments) &&
        options.arguments.every((argument) => typeof argument === "string"),
    ),
  );
  assert.ok(calls.some(({ script }) => script.includes("ZREMRANGEBYSCORE")));
  assert.ok(calls.some(({ script }) => script.includes("local consumed = redis.call")));
  assert.ok(calls.some(({ script }) => script.includes("local failures = redis.call")));
  assert.ok(calls.some(({ script }) => script.includes('redis.call("DEL", KEYS[1])')));
  assert.equal(connectCalls, 0);

  await assert.rejects(
    getRedisClient(async () => {
      throw new Error("Redis connection failed");
    }),
    { statusCode: 503 },
  );

  ready = false;
  let verificationCalls = 0;
  const unavailableProtection = createOtpVerificationProtection({
    store: createRedisStore(client),
    policy,
  });
  await assert.rejects(
    unavailableProtection({
      ...verification,
      verify: async () => {
        verificationCalls += 1;
        return true;
      },
    }),
    { statusCode: 503 },
  );
  assert.equal(verificationCalls, 0);
  assert.equal(connectCalls, 0);
});
