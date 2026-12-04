import { createHmac, randomUUID } from "node:crypto";
import { isIP } from "node:net";

const HASH_TAG = "{otp-verification}";
const REDIS_IMPORT_PATH = "../../../../config/redis.js";

const createProtectionError = (message, statusCode) =>
  Object.assign(new Error(message), { statusCode });

const unavailableError = () =>
  createProtectionError(
    "OTP verification protection is unavailable.",
    503,
  );

const tooManyAttemptsError = () =>
  createProtectionError(
    "Too many verification attempts. Please try again later.",
    429,
  );

const invalidOtpError = () =>
  createProtectionError("Invalid or expired OTP", 400);

const parsePositiveInteger = (env, name, defaultValue, maximum) => {
  const value = env[name];
  if (value === undefined || value.trim() === "") return defaultValue;

  if (!/^\d+$/.test(value.trim())) throw unavailableError();
  const parsed = Number(value.trim());
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > maximum) {
    throw unavailableError();
  }
  return parsed;
};

export const readOtpVerificationPolicy = (env = process.env) => {
  const hashSecret = env.OTP_ABUSE_HASH_SECRET;
  if (!hashSecret || Buffer.byteLength(hashSecret, "utf8") < 32) {
    throw unavailableError();
  }

  const lockTtlSeconds = parsePositiveInteger(
    env,
    "OTP_VERIFICATION_LOCK_TTL_SECONDS",
    900,
    86400,
  );
  if (lockTtlSeconds < 60) throw unavailableError();

  return {
    maxFailedAttempts: parsePositiveInteger(
      env,
      "OTP_MAX_FAILED_ATTEMPTS",
      5,
      1000,
    ),
    maxRequestsPerMobile: parsePositiveInteger(
      env,
      "OTP_MAX_VERIFICATION_REQUESTS_PER_MOBILE",
      10,
      100000,
    ),
    maxRequestsPerIp: parsePositiveInteger(
      env,
      "OTP_MAX_VERIFICATION_REQUESTS_PER_IP",
      20,
      100000,
    ),
    windowSeconds: parsePositiveInteger(
      env,
      "OTP_VERIFICATION_RATE_LIMIT_WINDOW_SECONDS",
      900,
      86400,
    ),
    lockoutSeconds: parsePositiveInteger(
      env,
      "OTP_VERIFICATION_LOCKOUT_SECONDS",
      900,
      86400,
    ),
    lockTtlSeconds,
    mockConsumptionTtlSeconds: parsePositiveInteger(
      env,
      "OTP_MOCK_OTP_CONSUMPTION_TTL_SECONDS",
      900,
      86400,
    ),
    hashSecret,
  };
};

const canonicalizeIpv6 = (address) => {
  let value = address.toLowerCase();
  const lastColon = value.lastIndexOf(":");
  if (value.includes(".")) {
    const ipv4 = value.slice(lastColon + 1);
    if (isIP(ipv4) !== 4) return null;
    const octets = ipv4.split(".").map(Number);
    value = `${value.slice(0, lastColon)}:${(
      (octets[0] << 8) |
      octets[1]
    ).toString(16)}:${((octets[2] << 8) | octets[3]).toString(16)}`;
  }

  const halves = value.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missingGroups = 8 - left.length - right.length;
  if ((halves.length === 1 && missingGroups !== 0) ||
      (halves.length === 2 && missingGroups < 1)) {
    return null;
  }

  const groups = [
    ...left,
    ...Array(missingGroups).fill("0"),
    ...right,
  ];
  if (
    groups.length !== 8 ||
    groups.some((group) => !/^[a-f\d]{1,4}$/.test(group))
  ) {
    return null;
  }

  if (
    groups.slice(0, 5).every((group) => Number.parseInt(group, 16) === 0) &&
    Number.parseInt(groups[5], 16) === 0xffff
  ) {
    const first = Number.parseInt(groups[6], 16);
    const second = Number.parseInt(groups[7], 16);
    return `${first >> 8}.${first & 255}.${second >> 8}.${second & 255}`;
  }

  return groups.map((group) => group.padStart(4, "0")).join(":");
};

const normalizeClientIp = (clientIp) => {
  if (typeof clientIp !== "string") throw unavailableError();
  const address = clientIp.trim();
  const ipVersion = isIP(address);
  if (!ipVersion) throw unavailableError();
  if (ipVersion === 4) return address;
  const canonical = canonicalizeIpv6(address);
  if (!canonical) throw unavailableError();
  return canonical;
};

const mobileKeys = (mobileId) => {
  const prefix = `${HASH_TAG}:mobile:${mobileId}`;
  return {
    requests: `${prefix}:requests`,
    failures: `${prefix}:failures`,
    lockout: `${prefix}:lockout`,
    lock: `${prefix}:lock`,
    consumed: `${prefix}:consumed`,
  };
};

const ipRequestsKey = (ipId) =>
  `${HASH_TAG}:ip:${ipId}:requests`;

const BEGIN_SCRIPT = `
local serverTime = redis.call("TIME")
local now = tonumber(serverTime[1]) * 1000 + math.floor(tonumber(serverTime[2]) / 1000)
local windowMs = tonumber(ARGV[1])
local mobileLimit = tonumber(ARGV[2])
local ipLimit = tonumber(ARGV[3])
local requestId = ARGV[4]
local lockToken = ARGV[5]
local lockTtl = tonumber(ARGV[6])
local mockCandidate = ARGV[7] == "1"
local maxFailures = tonumber(ARGV[8])
local lockoutTtl = tonumber(ARGV[9])

redis.call("ZREMRANGEBYSCORE", KEYS[1], "-inf", now - windowMs)
redis.call("ZREMRANGEBYSCORE", KEYS[2], "-inf", now - windowMs)
local mobileCount = redis.call("ZCARD", KEYS[1])
local ipCount = redis.call("ZCARD", KEYS[2])
if mobileCount >= mobileLimit or ipCount >= ipLimit then
  return { "rate" }
end

redis.call("ZADD", KEYS[1], now, requestId .. ":mobile")
redis.call("ZADD", KEYS[2], now, requestId .. ":ip")
redis.call("PEXPIRE", KEYS[1], windowMs)
redis.call("PEXPIRE", KEYS[2], windowMs)

if redis.call("EXISTS", KEYS[3]) == 1 then
  return { "locked" }
end
if redis.call("EXISTS", KEYS[4]) == 1 then
  return { "busy" }
end

local function recordFailure()
  local failures = redis.call("INCR", KEYS[5])
  if failures == 1 then redis.call("EXPIRE", KEYS[5], lockoutTtl) end
  if failures >= maxFailures then
    redis.call("SET", KEYS[3], "1", "EX", lockoutTtl)
    return "locked"
  end
  return "consumed"
end

if mockCandidate and redis.call("EXISTS", KEYS[6]) == 1 then
  return { recordFailure() }
end

redis.call("SET", KEYS[4], lockToken, "EX", lockTtl, "NX")
return { "ok" }
`;

const SUCCESS_SCRIPT = `
if redis.call("GET", KEYS[1]) ~= ARGV[1] then return { "lost" } end

if ARGV[2] == "1" then
  local consumed = redis.call(
    "SET",
    KEYS[2],
    "1",
    "EX",
    tonumber(ARGV[3]),
    "NX"
  )
  if not consumed then
    local failures = redis.call("INCR", KEYS[3])
    if failures == 1 then redis.call("EXPIRE", KEYS[3], tonumber(ARGV[4])) end
    if failures >= tonumber(ARGV[5]) then
      redis.call("SET", KEYS[4], "1", "EX", tonumber(ARGV[4]))
      redis.call("DEL", KEYS[1])
      return { "locked" }
    end
    redis.call("DEL", KEYS[1])
    return { "consumed" }
  end
end

redis.call("DEL", KEYS[3], KEYS[4], KEYS[1])
return { "ok" }
`;

const FAILURE_SCRIPT = `
if redis.call("GET", KEYS[1]) ~= ARGV[1] then return { "lost" } end
local failures = redis.call("INCR", KEYS[2])
if failures == 1 then redis.call("EXPIRE", KEYS[2], tonumber(ARGV[2])) end
if failures >= tonumber(ARGV[3]) then
  redis.call("SET", KEYS[3], "1", "EX", tonumber(ARGV[2]))
  redis.call("DEL", KEYS[1])
  return { "locked" }
end
redis.call("DEL", KEYS[1])
return { "failed" }
`;

const RELEASE_SCRIPT = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  redis.call("DEL", KEYS[1])
  return 1
end
return 0
`;

export const getRedisClient = async (
  loadRedisModule = () => import(REDIS_IMPORT_PATH),
) => {
  if (process.env.OTP_ABUSE_REDIS_SHARED?.trim().toLowerCase() !== "true") {
    throw unavailableError();
  }

  try {
    const redisModule = await loadRedisModule();
    if (!redisModule.default.isReady) throw unavailableError();
    return redisModule.default;
  } catch {
    throw unavailableError();
  }
};

export const createRedisStore = (client) => {
  const run = async (script, keys, args) => {
    try {
      if (!client.isReady) throw unavailableError();
      const result = await client.eval(script, {
        keys,
        arguments: args.map(String),
      });
      return Array.isArray(result) ? String(result[0]) : String(result);
    } catch {
      throw unavailableError();
    }
  };

  return {
    begin: ({ mobileId, ipId, token, mockCandidate, now, policy }) => {
      const keys = mobileKeys(mobileId);
      return run(
        BEGIN_SCRIPT,
        [
          keys.requests,
          ipRequestsKey(ipId),
          keys.lockout,
          keys.lock,
          keys.failures,
          keys.consumed,
        ],
        [
          policy.windowSeconds * 1000,
          policy.maxRequestsPerMobile,
          policy.maxRequestsPerIp,
          randomUUID(),
          token,
          policy.lockTtlSeconds,
          mockCandidate ? 1 : 0,
          policy.maxFailedAttempts,
          policy.lockoutSeconds,
        ],
      );
    },
    succeed: ({ mobileId, token, mockCandidate, policy }) => {
      const keys = mobileKeys(mobileId);
      return run(
        SUCCESS_SCRIPT,
        [keys.lock, keys.consumed, keys.failures, keys.lockout],
        [
          token,
          mockCandidate ? 1 : 0,
          policy.mockConsumptionTtlSeconds,
          policy.lockoutSeconds,
          policy.maxFailedAttempts,
        ],
      );
    },
    fail: ({ mobileId, token, policy }) => {
      const keys = mobileKeys(mobileId);
      return run(
        FAILURE_SCRIPT,
        [keys.lock, keys.failures, keys.lockout],
        [token, policy.lockoutSeconds, policy.maxFailedAttempts],
      );
    },
    release: ({ mobileId, token }) => {
      const keys = mobileKeys(mobileId);
      return run(RELEASE_SCRIPT, [keys.lock], [token]);
    },
  };
};

export const createOtpVerificationProtection = ({
  store,
  policy,
  now = Date.now,
  makeToken = randomUUID,
}) => {
  if (!store || !policy?.hashSecret) throw unavailableError();

  const identify = (type, value) =>
    createHmac("sha256", policy.hashSecret)
      .update(`${type}:${value}`)
      .digest("hex");

  return async ({ mobile, clientIp, mockCandidate, verify }) => {
    const normalizedIp = normalizeClientIp(clientIp);
    if (
      typeof mobile !== "string" ||
      !/^\+[1-9]\d{7,14}$/.test(mobile) ||
      typeof verify !== "function"
    ) {
      throw unavailableError();
    }
    const mobileId = identify("mobile", mobile);
    const ipId = identify("ip", normalizedIp);
    const token = makeToken();

    let beginStatus;
    try {
      beginStatus = await store.begin({
        mobileId,
        ipId,
        token,
        mockCandidate,
        now: now(),
        policy,
      });
    } catch {
      throw unavailableError();
    }

    if (beginStatus === "rate" || beginStatus === "locked" || beginStatus === "busy") {
      throw tooManyAttemptsError();
    }
    if (beginStatus === "consumed") throw invalidOtpError();
    if (beginStatus !== "ok") throw unavailableError();

    let settled = false;
    let preserveLock = false;
    try {
      if (mockCandidate) {
        let successStatus;
        try {
          successStatus = await store.succeed({
            mobileId,
            token,
            mockCandidate: true,
            policy,
            now: now(),
          });
        } catch {
          preserveLock = true;
          throw unavailableError();
        }

        settled = true;
        if (successStatus === "consumed") throw invalidOtpError();
        if (successStatus === "locked") throw tooManyAttemptsError();
        if (successStatus !== "ok") throw unavailableError();
        return true;
      }

      let verified;
      try {
        verified = await verify();
      } catch (error) {
        if (error?.statusCode === 400) {
          try {
            const failureStatus = await store.fail({
              mobileId,
              token,
              policy,
              now: now(),
            });
            if (failureStatus !== "failed" && failureStatus !== "locked") {
              preserveLock = true;
              throw unavailableError();
            }
            settled = true;
          } catch {
            preserveLock = true;
            throw unavailableError();
          }
        }
        throw error;
      }

      try {
        const successStatus = await store.succeed({
          mobileId,
          token,
          mockCandidate: false,
          policy,
          now: now(),
        });
        if (successStatus !== "ok") throw unavailableError();
        settled = true;
      } catch {
        preserveLock = true;
        throw unavailableError();
      }
      return verified;
    } finally {
      if (!settled && !preserveLock) {
        try {
          await store.release({ mobileId, token, now: now() });
        } catch {
          throw unavailableError();
        }
      }
    }
  };
};

let redisClientPromise;

export const protectOtpVerification = async (verification) => {
  const policy = readOtpVerificationPolicy();

  try {
    if (
      process.env.OTP_ABUSE_REDIS_SHARED?.trim().toLowerCase() !== "true"
    ) {
      throw unavailableError();
    }
    redisClientPromise ??= getRedisClient();
    const client = await redisClientPromise;
    const protection = createOtpVerificationProtection({
      store: createRedisStore(client),
      policy,
    });
    return await protection(verification);
  } catch (error) {
    if (error?.statusCode) throw error;
    throw unavailableError();
  }
};
