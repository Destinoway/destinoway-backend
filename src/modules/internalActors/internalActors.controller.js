import Joi from "joi";
import { ActorAssignmentError, grantCaptainAssignment, revokeCaptainAssignment } from "../user/userActorAssignment.service.js";

const objectIdPattern = /^[a-f\d]{24}$/i;
const operationSchema = Joi.object({
  globalUserId: Joi.string().pattern(objectIdPattern).required(),
  operationKey: Joi.string().trim().min(8).max(128).pattern(/^[a-zA-Z0-9._:-]+$/).required(),
  performedBy: Joi.string().trim().min(1).max(128).required(),
}).unknown(false);

const captainGrantSchema = operationSchema.keys({
  grantReference: Joi.string().trim().min(1).max(200).required(),
});
const captainRevokeSchema = operationSchema.keys({
  revokeReference: Joi.string().trim().min(1).max(200).required(),
});

const sendOperationError = (res, error) => {
  if (!(error instanceof ActorAssignmentError)) return false;
  res.status(error.statusCode).json({
    success: false,
    error: { code: error.code, message: error.message },
  });
  return true;
};

const handle = (schema, operation, req, res, next, newOperationStatus = 200) =>
  Promise.resolve().then(async () => {
    const { error, value } = schema.validate(req.body, {
      abortEarly: true,
      allowUnknown: false,
      convert: false,
    });
    if (error) {
      return res.status(400).json({
        success: false,
        error: { code: "VALIDATION_ERROR", message: "Request body is invalid" },
      });
    }

    const reference = value.grantReference ?? value.revokeReference;
    const result = await operation({
      globalUserId: value.globalUserId,
      reference,
      operationKey: value.operationKey,
      performedBy: value.performedBy,
    });
    return res.status(result.replayed ? 200 : newOperationStatus).json({
      success: true,
      data: result,
    });
  }).catch((error) => {
    if (sendOperationError(res, error)) return;
    return next(error);
  });

export const grantCaptain = (req, res, next) =>
  handle(captainGrantSchema, grantCaptainAssignment, req, res, next, 201);

export const revokeCaptain = (req, res, next) =>
  handle(captainRevokeSchema, revokeCaptainAssignment, req, res, next);
