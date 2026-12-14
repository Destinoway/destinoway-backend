import Joi from "joi";
import {
  CaptainIdentityRegistrationError,
  registerCaptainGlobalIdentity,
} from "./captainIdentityRegistration.service.js";

const registrationSchema = Joi.object({
  email: Joi.string().trim().email().max(254),
  mobileCountryCode: Joi.string()
    .trim()
    .pattern(/^\+?[1-9]\d{0,2}$/)
    .required(),
  mobile: Joi.string().trim().min(1).max(20).required(),
  mobileVerificationProof: Joi.string()
    .trim()
    .pattern(/^[a-f\d]{64}$/i)
    .required(),
  applicationReference: Joi.string().trim().min(1).max(200).required(),
  requestKey: Joi.string()
    .trim()
    .min(8)
    .max(128)
    .pattern(/^[a-zA-Z0-9._:-]+$/)
    .required(),
}).unknown(false);

const sendError = (res, statusCode, code, message) =>
  res.status(statusCode).json({
    success: false,
    error: { code, message },
  });

export const registerCaptainIdentity = (req, res, next) =>
  Promise.resolve()
    .then(async () => {
      const { error, value } = registrationSchema.validate(req.body, {
        abortEarly: true,
        allowUnknown: false,
        convert: false,
      });
      if (error) {
        return sendError(
          res,
          400,
          "VALIDATION_ERROR",
          "Request body is invalid",
        );
      }

      const result = await registerCaptainGlobalIdentity(value);
      const statusCode =
        result.replayed || result.existingIdentity ? 200 : 201;
      return res.status(statusCode).json({
        success: true,
        data: {
          globalUserId: result.globalUserId,
          identityCreated: result.identityCreated,
          existingIdentity: result.existingIdentity,
          actorStatus: "not_assigned",
          applicationReference: result.applicationReference,
        },
      });
    })
    .catch((error) => {
      if (error instanceof CaptainIdentityRegistrationError) {
        return sendError(
          res,
          error.statusCode,
          error.code,
          error.message,
        );
      }
      return next(error);
    });
