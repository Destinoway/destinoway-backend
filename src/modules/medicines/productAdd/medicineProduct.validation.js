import Joi from "joi";

export const createMedicineProductValidation = Joi.object({
  name: Joi.string().trim().min(2).max(200).required(),
  slug: Joi.string().trim().lowercase().max(220).allow(""),
  description: Joi.string().trim().max(5000).allow(""),
  packSize: Joi.string().trim().min(1).max(200).required(),
  imageUrl: Joi.string().trim().uri().allow(""),
  mrp: Joi.number().min(0).allow(null),
  indicativePrice: Joi.number().min(0).allow(null),
  discountPercent: Joi.number().min(0).max(100),
  availability: Joi.string().valid("in_stock", "limited", "out_of_stock"),
  activeStatus: Joi.boolean(),
  status: Joi.string().valid("pending", "cancel", "delevird"),
});
