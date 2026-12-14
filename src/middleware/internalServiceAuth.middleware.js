import { timingSafeEqual } from "node:crypto";

const SERVICE_TOKEN_BYTES = 32;
const SERVICE_TOKEN_HEX_LENGTH = SERVICE_TOKEN_BYTES * 2;
const SERVICE_TOKEN_PATTERN = /^[a-f\d]{64}$/i;
const unauthorized = (res) => res.status(401).json({ valid: false });

const readConfiguredSecret = () => {
  const secret = process.env.INTERNAL_SERVICE_TOKEN;
  if (typeof secret !== "string" || !SERVICE_TOKEN_PATTERN.test(secret)) return null;

  const bytes = Buffer.from(secret, "hex");
  if (bytes.length !== SERVICE_TOKEN_BYTES) return null;
  return bytes;
};

const safelyMatches = (expected, candidate) => {
  const wellFormed =
    typeof candidate === "string" &&
    candidate.length === SERVICE_TOKEN_HEX_LENGTH &&
    SERVICE_TOKEN_PATTERN.test(candidate);
  const candidateBytes = wellFormed ? Buffer.from(candidate, "hex") : Buffer.alloc(0);
  if (candidateBytes.length !== expected.length) {
    // timingSafeEqual requires equal lengths; compare against a same-size dummy
    // value before rejecting a length mismatch.
    timingSafeEqual(expected, Buffer.alloc(expected.length));
    return false;
  }
  return wellFormed && timingSafeEqual(expected, candidateBytes);
};

export const checkInternalServiceCredential = (candidate) => {
  const expected = readConfiguredSecret();
  if (!expected) return "not_configured";
  return safelyMatches(expected, candidate) ? "valid" : "unauthorized";
};

export const requireInternalService = (req, res, next) => {
  const result = checkInternalServiceCredential(req.get("x-internal-service-token"));
  if (result === "not_configured") return res.status(503).json({ valid: false });
  if (result === "unauthorized") return unauthorized(res);
  return next();
};
