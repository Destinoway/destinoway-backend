import { asyncHandler } from "../../middleware/asyncHandler.js";
import ApiError from "../../utils/response/ApiError.js";
import { sendSuccess } from "../../utils/response/ApiResponse.js";

import {
  checkWishlistService,
  getWishlistCityService,
  getWishlistHotelIdsService,
  getWishlistService,
  toggleWishlistService,
} from "./wishlist.service.js";

export const toggleWishlist = asyncHandler(async (req, res) => {
  const data = await toggleWishlistService(req.user._id, req.body?.hotelId);
  sendSuccess(res, "Wishlist updated", data);
});

export const getWishlist = asyncHandler(async (req, res) => {
  const data = await getWishlistService(req.user._id);
  sendSuccess(res, "Wishlist fetched", data);
});
export const getWishlistCity = asyncHandler(async (req, res) => {
  const { cityId } = req.params;

  if (!cityId) {
    throw new ApiError(400, "City id is required");
  }

  const data = await getWishlistCityService(
    req.user._id,
    cityId,
    req.currency
  );

  sendSuccess(res, "Wishlist city fetched", data);
});


export const checkWishlist = asyncHandler(async (req, res) => {
  const { hotelId } = req.params;
  if (!hotelId) {
    throw new ApiError(400, "Hotel id is required");
  }
  const data = await checkWishlistService(req.user._id, hotelId);
  sendSuccess(res, "Wishlist status", data);
});

export const getWishlistHotelIds = asyncHandler(async (req, res) => {
  const data = await getWishlistHotelIdsService(req.user._id);
  sendSuccess(res, "Wishlist ids fetched", data);
});
