import { checkCabServiceCredential } from "./cabServiceAuth.middleware.js";
import { checkInternalServiceCredential } from "./internalServiceAuth.middleware.js";

const fail = (res, status, code, message) =>
  res.status(status).json({ valid: false, error: { code, message } });

export const requireActorValidationService = (req, res, next) => {
  const requestedActor = req.body?.requestedActor;
  let service;
  let result;

  if (requestedActor === "customer") {
    const internalResult = checkInternalServiceCredential(
      req.get("x-internal-service-token"),
    );
    const cabResult = checkCabServiceCredential(
      req.get("x-cab-service-token"),
    );
    if (internalResult === "valid") {
      service = "trusted-internal-service";
      result = "valid";
    } else if (cabResult === "valid") {
      service = "cab-backend";
      result = "valid";
    } else if (
      internalResult === "not_configured" &&
      cabResult === "not_configured"
    ) {
      service = "trusted-internal-service";
      result = "not_configured";
    } else {
      service = "trusted-internal-service";
      result = "unauthorized";
    }
  } else if (requestedActor === "captain") {
    service = "cab-backend";
    result = checkCabServiceCredential(req.get("x-cab-service-token"));
  } else {
    return fail(res, 400, "UNSUPPORTED_ACTOR", "requestedActor is not supported");
  }

  if (result === "not_configured") {
    return fail(
      res,
      503,
      "INTERNAL_SERVICE_CONFIGURATION_ERROR",
      "Trusted service authentication is unavailable",
    );
  }
  if (result !== "valid") {
    return fail(
      res,
      401,
      "INTERNAL_SERVICE_UNAUTHORIZED",
      "Trusted service authentication failed",
    );
  }

  req.internalService = { service };
  return next();
};
