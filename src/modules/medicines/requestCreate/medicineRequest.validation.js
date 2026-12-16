import Joi from "joi";
import { MEDICINE_REQUEST_UPDATE_STATUSES } from "./medicineRequest.model.js";

export const createMedicineRequestValidation = Joi.object({
  requestId: Joi.string().trim().max(100).allow("", null),
  products: Joi.array()
    .items(
      Joi.object({
        productId: Joi.string().hex().length(24).required(),
        quantity: Joi.number().integer().min(1).required(),
      }),
    )
    .min(1),
  customerName: Joi.string().trim().min(2).max(200).required(),
  email: Joi.string().trim().lowercase().email().max(254).required(),
  mobile: Joi.string()
    .trim()
    .pattern(/^\+?[0-9][0-9\s()-]{6,19}$/)
    .required(),
  mobileCountryCode: Joi.string()
    .trim()
    .pattern(/^\+[1-9]\d{0,2}$/)
    .optional(),
  address: Joi.object({
    flatHouse: Joi.string().trim().min(1).max(200).required(),
    streetArea: Joi.string().trim().min(1).max(300).required(),
    landmark: Joi.string().trim().max(200).allow(""),
    city: Joi.string().trim().min(1).max(100).required(),
    state: Joi.string().trim().min(1).max(100).required(),
    pinCode: Joi.string()
      .trim()
      .pattern(/^[A-Za-z0-9 -]{4,10}$/)
      .required(),
    deliveryNote: Joi.string().trim().max(1000).allow(""),
  }).required(),
  customerNote: Joi.string().trim().max(2000).allow(""),
});

export const updateMedicineRequestStatusValidation = Joi.object({
  status: Joi.string()
    .valid(...MEDICINE_REQUEST_UPDATE_STATUSES)
    .required(),
  remarks: Joi.when("status", {
    is: "cancelled",
    then: Joi.string()
      .trim()
      .min(5)
      .max(1000)
      .required()
      .messages({
        "any.required": "Please provide a valid reason for cancellation.",
        "string.empty": "Please provide a valid reason for cancellation.",
        "string.min":
          "Please provide a valid reason for cancellation (at least 5 characters).",
      }),
    otherwise: Joi.string().trim().max(1000).allow(""),
  }),
});
