import { timingSafeEqual } from "node:crypto";

const SERVICE_TOKEN_BYTES = 32;
const SERVICE_TOKEN_HEX_LENGTH = SERVICE_TOKEN_BYTES * 2;
const SERVICE_TOKEN_PATTERN = /^[a-f\d]{64}$/i;

const fail = (res, status, code, message) =>
  res.status(status).json({ success: false, error: { code, message } });

const parseSecret = (secret) => {
  if (typeof secret !== "string" || !SERVICE_TOKEN_PATTERN.test(secret)) return null;
  const bytes = Buffer.from(secret, "hex");
  return bytes.length === SERVICE_TOKEN_BYTES ? bytes : null;
};

const readConfiguredSecrets = () => {
  const primary = parseSecret(process.env.CAB_INTERNAL_SERVICE_TOKEN);
  const previousValue = process.env.CAB_INTERNAL_SERVICE_TOKEN_PREVIOUS;
  const previous = previousValue ? parseSecret(previousValue) : null;
  if (!primary || (previousValue && !previous)) return null;
  return [primary, previous || Buffer.alloc(SERVICE_TOKEN_BYTES)];
};

const safelyMatches = (expected, candidate) => {
  const wellFormed =
    typeof candidate === "string" &&
    candidate.length === SERVICE_TOKEN_HEX_LENGTH &&
    SERVICE_TOKEN_PATTERN.test(candidate);
  const candidateBytes = wellFormed ? Buffer.from(candidate, "hex") : Buffer.alloc(0);

  if (candidateBytes.length !== expected.length) {
    timingSafeEqual(expected, Buffer.alloc(expected.length));
    return false;
  }
  return wellFormed && timingSafeEqual(expected, candidateBytes);
};

export const checkCabServiceCredential = (candidate) => {
  const expectedSecrets = readConfiguredSecrets();
  if (!expectedSecrets) return "not_configured";

  const primaryMatch = safelyMatches(expectedSecrets[0], candidate);
  const previousMatch = safelyMatches(expectedSecrets[1], candidate);
  return primaryMatch | previousMatch ? "valid" : "unauthorized";
};

export const requireCabService = (req, res, next) => {
  const result = checkCabServiceCredential(req.get("x-cab-service-token"));
  if (result === "not_configured") {
    return fail(
      res,
      503,
      "INTERNAL_SERVICE_AUTH_NOT_CONFIGURED",
      "Trusted service authentication is unavailable",
    );
  }

  if (result === "unauthorized") {
    return fail(
      res,
      401,
      "INTERNAL_SERVICE_AUTH_FAILED",
      "Trusted service authentication failed",
    );
  }

  req.internalService = { service: "cab-backend" };
  return next();
};
