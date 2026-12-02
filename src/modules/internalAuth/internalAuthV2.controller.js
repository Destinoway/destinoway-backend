import Joi from "joi";
import {
  ActorValidationError,
  validateActorAccessToken,
} from "./internalAuth.service.js";

const actorValidationSchema = Joi.object({
  accessToken: Joi.string().min(1).max(8192).required(),
  requestedActor: Joi.string().valid("customer", "captain").required(),
  requestId: Joi.string().trim().min(1).max(128).required(),
}).unknown(false);

export const validateActorValidationRequest = (req, res, next) => {
  const { error, value } = actorValidationSchema.validate(req.body, {
    abortEarly: true,
    allowUnknown: false,
    convert: false,
  });
  if (error) {
    const unsupportedActor =
      typeof req.body?.requestedActor === "string" &&
      !["customer", "captain"].includes(req.body.requestedActor);
    return res.status(400).json({
      valid: false,
      error: {
        code: unsupportedActor ? "UNSUPPORTED_ACTOR" : "VALIDATION_ERROR",
        message: unsupportedActor
          ? "requestedActor is not supported"
          : "Request body is invalid",
      },
    });
  }
  req.actorValidationRequest = value;
  return next();
};

export const validateActorToken = async (req, res) => {
  try {
    const result = await validateActorAccessToken(
      req.actorValidationRequest.accessToken,
      req.actorValidationRequest.requestedActor,
    );
    return res.status(200).json({ valid: true, ...result });
  } catch (error) {
    if (!(error instanceof ActorValidationError)) {
      return res.status(500).json({
        valid: false,
        error: { code: "ACTOR_VALIDATION_UNAVAILABLE", message: "Actor validation could not be completed" },
      });
    }
    return res.status(error.statusCode).json({
      valid: false,
      error: { code: error.code, message: error.message },
    });
  }
};
