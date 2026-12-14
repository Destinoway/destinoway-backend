import { randomInt } from "node:crypto";
import { ApiError } from "@destinoway/shared";

// Same limits as mobile OTP verification.
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

const otpStore = new Map();
// Counted per email/value, not per OTP, so requesting a new OTP does not give
// more guesses. Kept in memory because the OTPs themselves are.
const failedAttempts = new Map();

const removeExpired = (map) => {
  const now = Date.now();
  for (const [key, entry] of map) {
    if (entry.expiresAt <= now) map.delete(key);
  }
};

const assertNotLocked = (key) => {
  const failures = failedAttempts.get(key);
  if (
    failures &&
    failures.expiresAt > Date.now() &&
    failures.count >= MAX_FAILED_ATTEMPTS
  ) {
    throw new ApiError(429, "Too many wrong OTP attempts. Please try again after 15 minutes.");
  }
};

const recordFailure = (key) => {
  const now = Date.now();
  const current = failedAttempts.get(key);
  const failures =
    current && current.expiresAt > now
      ? current
      : { count: 0, expiresAt: now + LOCKOUT_MS };

  failures.count += 1;
  if (failures.count >= MAX_FAILED_ATTEMPTS) {
    failures.expiresAt = now + LOCKOUT_MS;
    otpStore.delete(key);
  }
  failedAttempts.set(key, failures);
};

export const generateOtp = () => {
  return randomInt(100000, 1000000);
};

const normalizeKey = (key) => {
  if (!key) return "";

  return key.toString().trim().replace(/\s+/g, "");
};

const buildKey = (type, value) => {
  const normalized = normalizeKey(value);
  return `${type}:${normalized}`;
};

export const sendOtp = async (type, value) => {
  const key = buildKey(type, value);

  removeExpired(otpStore);
  removeExpired(failedAttempts);
  assertNotLocked(key);

  const otp = generateOtp();

  otpStore.set(key, {
    otp,
    expiresAt: Date.now() + 5 * 60 * 1000,
  });

  return otp; // ✅ THIS IS CRITICAL
};
export const verifyOtp = async (type, value, inputOtp) => {
  const key = buildKey(type, value);

  assertNotLocked(key);

  const record = otpStore.get(key);

  if (!record) {
    throw new ApiError(400, "OTP not found or expired. Please request a new OTP.");
  }

  if (record.expiresAt <= Date.now()) {
    otpStore.delete(key);
    throw new ApiError(400, "OTP expired. Please request a new OTP.");
  }

  if (record.otp !== Number(inputOtp)) {
    recordFailure(key);
    throw new ApiError(400, "Invalid OTP");
  }

  otpStore.delete(key);
  failedAttempts.delete(key);

  return true;
};
