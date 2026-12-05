import { Router } from "express";
import { protect } from "../../middleware/auth.middleware.js";
import { checkPermission } from "../../middleware/checkPermission.js";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { sendError, sendSuccess } from "../../utils/response/ApiResponse.js";
import BusMarkup, { busMarkupSettingsId } from "./busMarkup.model.js";
import { getBusMarkup } from "./busPricing.js";

const router = Router();
const markupFields = ["flatMarkup", "markupPercent"];

router.get("/", protect, checkPermission("Markups", "read"), asyncHandler(async (_req, res) =>
  sendSuccess(res, "Bus markup fetched", await getBusMarkup())));

router.patch("/", protect, checkPermission("Markups", "update"), asyncHandler(async (req, res) => {
  const entries = Object.entries(req.body ?? {});
  if (!entries.length || entries.some(([field, value]) =>
    !markupFields.includes(field) || typeof value !== "number" || value < 0 ||
    !Number.isSafeInteger(Math.round(value * 100)) || value !== Math.round(value * 100) / 100)) {
    return sendError(res, "Provide flatMarkup and/or markupPercent as non-negative numbers with at most two decimal places", 400);
  }

  const settings = await BusMarkup.findOneAndUpdate(
    { _id: busMarkupSettingsId },
    { $set: Object.fromEntries(entries) },
    { upsert: true, returnDocument: "after", runValidators: true },
  ).lean();
  return sendSuccess(res, "Bus markup saved", await getBusMarkup(settings));
}));

export default router;
