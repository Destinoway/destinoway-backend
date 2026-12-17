import Joi from "joi";
import { isValidPackSize, stockOptions } from "./medicineProduct.rules.js";

const amount = Joi.number().strict().min(0).precision(2);

export const createMedicineProductValidation = Joi.object({
  name: Joi.string().trim().min(2).max(200).required(),
  slug: Joi.string().trim().lowercase().max(220).allow(""),
  description: Joi.string().trim().max(5000).allow(""),
  packSize: Joi.string()
    .trim()
    .max(200)
    .custom((value, helpers) =>
      isValidPackSize(value) ? value : helpers.error("any.invalid"),
    )
    .messages({ "any.invalid": "Enter a pack size such as 10 tablets or 100 ml" })
    .required(),
  imageUrl: Joi.string().trim().uri().allow(""),
  mrp: amount.required(),
  discountPercent: amount.max(100),
  availability: Joi.string().valid(...stockOptions),
  activeStatus: Joi.boolean().strict(),
}).required();

export const updateMedicineProductValidation = createMedicineProductValidation
  .fork(["name", "packSize", "mrp"], (field) => field.optional())
  .min(1);

export const updateMedicineProductStatusValidation = Joi.object({
  activeStatus: Joi.boolean().strict().required(),
}).required();

export const medicineProductQueryValidation = Joi.object({
  search: Joi.string().trim().max(200).allow(""),
  activeStatus: Joi.boolean(),
  availability: Joi.string().valid(...stockOptions),
  page: Joi.number().integer().min(1),
  limit: Joi.number().integer().min(1).max(100),
  sortBy: Joi.string().valid(
    "name",
    "mrp",
    "discountPercent",
    "activeStatus",
    "createdAt",
    "updatedAt",
  ),
  sortOrder: Joi.string().valid("asc", "desc"),
  startDate: Joi.string().isoDate(),
  endDate: Joi.string().isoDate(),
});
