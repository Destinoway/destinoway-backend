import Joi from "joi";
import { validateCustomerAccessToken } from "./internalAuth.service.js";

const requestSchema = Joi.object({
  accessToken: Joi.string().min(1).max(8192).required(),
}).unknown(false);

export const validateToken = (req, res, next) => {
  return Promise.resolve().then(async () => {
    const { error, value } = requestSchema.validate(req.body, {
      abortEarly: true,
      allowUnknown: false,
    });

    if (error) return res.status(400).json({ valid: false });

    const identity = await validateCustomerAccessToken(value.accessToken);
    if (!identity) return res.status(401).json({ valid: false });

    return res.status(200).json({ valid: true, identity });
  }).catch(next);
};
