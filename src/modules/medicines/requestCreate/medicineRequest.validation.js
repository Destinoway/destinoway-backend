import Joi from "joi";

export const createMedicineRequestValidation = Joi.object({
  consent:Joi.valid(true).required().messages({"any.only":"Please confirm permission to share this request with the pharmacy."}),
  alternatePhone:Joi.string().trim().pattern(/^\+?[0-9][0-9 ()-]{6,19}$/).allow(""),
  idempotencyKey:Joi.string().min(16).max(100).pattern(/^[a-zA-Z0-9_-]+$/).required(),
  requestId: Joi.string().trim().max(100).allow("", null),
  products: Joi.array()
    .items(
      Joi.object({
        productId: Joi.string().hex().lowercase().length(24).required(),
        quantity: Joi.number().integer().min(1).max(10000).required(),
      }),
    )
    .min(1).max(50).unique("productId"),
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
}).custom((value,helpers)=>value.requestId||value.products?.length?value:helpers.error("any.invalid"))
.messages({"any.invalid":"Add a medicine or a prescription photo before submitting."});
