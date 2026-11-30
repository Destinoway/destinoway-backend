import Joi from "joi";
import {
  getCustomerProfileForAccessToken,
  validateCustomerAccessToken,
} from "./internalAuth.service.js";
import { sendSuccess } from "../../utils/response/ApiResponse.js";

const accessTokenRequestSchema = Joi.object({
  accessToken: Joi.string().min(1).max(8192).required(),
}).unknown(false);

export const validateToken = (req, res, next) => {
  return Promise.resolve().then(async () => {
    const { error, value } = accessTokenRequestSchema.validate(req.body, {
      abortEarly: true,
      allowUnknown: false,
    });

    if (error) return res.status(400).json({ valid: false });

    const identity = await validateCustomerAccessToken(value.accessToken);
    if (!identity) return res.status(401).json({ valid: false });

    return res.status(200).json({ valid: true, identity });
  }).catch(next);
};

export const getCustomerProfile = (req, res, next) => {
  return Promise.resolve().then(async () => {
    const { error, value } = accessTokenRequestSchema.validate(req.body, {
      abortEarly: true,
      allowUnknown: false,
    });

    if (error) return res.status(400).json({ valid: false });

    const profile = await getCustomerProfileForAccessToken(value.accessToken);
    if (!profile) return res.status(401).json({ valid: false });

    return sendSuccess(res, "Customer profile fetched successfully", {
      profile,
    });
  }).catch(next);
};
