import express from "express";
import mongoose from "mongoose";
import { asyncHandler } from "../../../middleware/asyncHandler.js";
import { protect } from "../../../middleware/auth.middleware.js";
import { checkPermission } from "../../../middleware/checkPermission.js";
import { sendError, sendSuccess } from "../../../utils/response/ApiResponse.js";
import { getAvailability } from "./availability.js";
import PopularBusRoute from "./popularRoute.model.js";

const router = express.Router();
export const adminPopularBusRoutes = express.Router();
const sort = { sortOrder: 1, _id: 1 };
const indiaDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" });

router.get("/", asyncHandler(async (req, res) => {
  const { onward = indiaDate.format(new Date()), offset = "0", limit = "8" } = req.query;
  if (typeof onward !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(onward)) {
    return sendError(res, "onward must be a valid date in YYYY-MM-DD format", 400);
  }
  const date = new Date(`${onward}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== onward || onward < indiaDate.format(new Date())) {
    return sendError(res, "onward must be today or a valid future date", 400);
  }
  if (typeof offset !== "string" || !/^\d{1,5}$/.test(offset) ||
      typeof limit !== "string" || !/^([1-9]|1[0-2])$/.test(limit)) {
    return sendError(res, "offset must be 0–99999 and limit must be 1–12", 400);
  }

  const routes = await PopularBusRoute.find({ isActive: true })
    .select("from to imageUrl sortOrder").sort(sort).skip(Number(offset)).limit(Number(limit) + 1).lean();
  const data = await Promise.all(routes.slice(0, Number(limit)).map(async (route) => ({
    ...route,
    onward,
    busesAvailable: await getAvailability(route, onward),
  })));
  return sendSuccess(res, "Popular bus routes", data, {
    nextOffset: routes.length > Number(limit) ? Number(offset) + Number(limit) : null,
  });
}));

adminPopularBusRoutes.use(protect);
adminPopularBusRoutes.param("id", (req, res, next, id) => {
  if (!mongoose.isObjectIdOrHexString(id)) return sendError(res, "Invalid route ID", 400);
  return next();
});

adminPopularBusRoutes.get("/", checkPermission("popularBusRoutes", "read"), asyncHandler(async (req, res) => {
  const routes = await PopularBusRoute.find().sort(sort).lean();
  return sendSuccess(res, "Popular bus routes", routes);
}));

function validateFields(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const { from, to, imageUrl, sortOrder, isActive } = body;
  if (![from, to].every((city) => typeof city === "string" && city.trim().length >= 2 && city.trim().length <= 100) ||
      from.trim().toLowerCase() === to.trim().toLowerCase() ||
      typeof imageUrl !== "string" || imageUrl.trim().length > 2048 ||
      (sortOrder !== undefined && (!Number.isSafeInteger(sortOrder) || sortOrder < 0)) ||
      (isActive !== undefined && typeof isActive !== "boolean")) return null;
  try {
    const url = new URL(imageUrl.trim());
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
  } catch {
    return null;
  }
  return { from: from.trim(), to: to.trim(), imageUrl: imageUrl.trim(), sortOrder, isActive };
}

const saveRoute = (status) => asyncHandler(async (req, res) => {
  const route = req.params.id ? await PopularBusRoute.findById(req.params.id) : new PopularBusRoute();
  if (!route) return sendError(res, "Popular bus route not found", 404);
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    return sendError(res, "A route object is required", 400);
  }
  const fields = validateFields({ ...route.toObject(), ...req.body });
  if (!fields) return sendError(res, "Provide two different cities, an HTTP(S) image URL and valid display settings", 400);
  try {
    route.set(fields);
    await route.save();
  } catch (error) {
    if (error.code === 11000) return sendError(res, "This bus route already exists", 409);
    throw error;
  }
  return sendSuccess(res, "Popular bus route saved", route, null, status);
});

adminPopularBusRoutes.post("/", checkPermission("popularBusRoutes", "write"), saveRoute(201));
adminPopularBusRoutes.post("/:id", checkPermission("popularBusRoutes", "update"), saveRoute(200));
adminPopularBusRoutes.delete("/:id", checkPermission("popularBusRoutes", "delete"), asyncHandler(async (req, res) => {
  const route = await PopularBusRoute.findByIdAndDelete(req.params.id);
  if (!route) return sendError(res, "Popular bus route not found", 404);
  return sendSuccess(res, "Popular bus route deleted");
}));

export default router;
