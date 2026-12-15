import mongoose from "mongoose";
import { asyncHandler } from "../../../../middleware/asyncHandler.js";
import { sendError, sendSuccess } from "../../../../utils/response/ApiResponse.js";
import PopularHotelDestination from "./popularDestination.model.js";

const sort = { sortOrder: 1, _id: 1 };

const isText = (value, min, max) =>
  typeof value === "string" && value.trim().length >= min && value.trim().length <= max;

function validateFields(body) {
  const { name, tagline, imageUrl, locationId, stateName, countryCode, sortOrder, isActive } = body;
  const locId = typeof locationId === "number" ? String(locationId) : locationId;
  if (!isText(name, 2, 100) ||
      !isText(locId, 1, 100) ||
      (tagline != null && tagline !== "" && !isText(tagline, 1, 150)) ||
      (stateName != null && stateName !== "" && !isText(stateName, 1, 100)) ||
      (countryCode != null && !(typeof countryCode === "string" && /^[A-Za-z]{2}$/.test(countryCode.trim()))) ||
      typeof imageUrl !== "string" || imageUrl.trim().length > 2048 ||
      (sortOrder !== undefined && (!Number.isSafeInteger(sortOrder) || sortOrder < 0)) ||
      (isActive !== undefined && typeof isActive !== "boolean")) return null;
  try {
    const url = new URL(imageUrl.trim());
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
  } catch {
    return null;
  }
  return {
    name: name.trim(),
    tagline: tagline ? tagline.trim() : "",
    imageUrl: imageUrl.trim(),
    locationId: locId.trim(),
    stateName: stateName ? stateName.trim() : null,
    countryCode: countryCode ? countryCode.trim().toUpperCase() : "IN",
    sortOrder,
    isActive,
  };
}

const saveDestination = (status) => asyncHandler(async (req, res) => {
  const destination = req.params.id
    ? await PopularHotelDestination.findById(req.params.id)
    : new PopularHotelDestination();
  if (!destination) return sendError(res, "Popular hotel destination not found", 404);
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    return sendError(res, "A destination object is required", 400);
  }
  const fields = validateFields({ ...destination.toObject(), ...req.body });
  if (!fields) {
    return sendError(res, "Provide a name, locationId, an HTTP(S) image URL and valid display settings", 400);
  }
  try {
    destination.set(fields);
    await destination.save();
  } catch (error) {
    if (error.code === 11000) return sendError(res, "This hotel destination already exists", 409);
    throw error;
  }
  return sendSuccess(res, "Popular hotel destination saved", destination, null, status);
});

// GET /api/v1/hotel/popular-destinations
export const getPopularHotelDestinations = asyncHandler(async (req, res) => {
  const { offset = "0", limit = "8" } = req.query;
  if (typeof offset !== "string" || !/^\d{1,5}$/.test(offset) ||
      typeof limit !== "string" || !/^([1-9]|1[0-2])$/.test(limit)) {
    return sendError(res, "offset must be 0–99999 and limit must be 1–12", 400);
  }

  const destinations = await PopularHotelDestination.find({ isActive: true })
    .select("name tagline imageUrl locationId stateName countryCode sortOrder")
    .sort(sort).skip(Number(offset)).limit(Number(limit) + 1).lean();

  return sendSuccess(res, "Popular hotel destinations", destinations.slice(0, Number(limit)), {
    nextOffset: destinations.length > Number(limit) ? Number(offset) + Number(limit) : null,
  });
});

// router.param("id") handler for admin routes
export const validatePopularDestinationId = (req, res, next, id) => {
  if (!mongoose.isObjectIdOrHexString(id)) return sendError(res, "Invalid destination ID", 400);
  return next();
};

export const listAdminPopularHotelDestinations = asyncHandler(async (req, res) => {
  const destinations = await PopularHotelDestination.find().sort(sort).lean();
  return sendSuccess(res, "Popular hotel destinations", destinations);
});

export const createPopularHotelDestination = saveDestination(201);
export const updatePopularHotelDestination = saveDestination(200);

export const deletePopularHotelDestination = asyncHandler(async (req, res) => {
  const destination = await PopularHotelDestination.findByIdAndDelete(req.params.id);
  if (!destination) return sendError(res, "Popular hotel destination not found", 404);
  return sendSuccess(res, "Popular hotel destination deleted");
});
