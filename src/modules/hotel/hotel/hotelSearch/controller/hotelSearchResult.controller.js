// import { asyncHandler } from "../../../../../middleware/asyncHandler.js";

// import {
//   sendSuccess,
//   sendError,
// } from "../../../../../utils/response/ApiResponse.js";

// import {
//   getHotelSearchResults,
// } from "../service/hotelSearchResult.service.js";

// export const getHotelSearchResultsController = asyncHandler(
//   async (req, res) => {
//     try {
//       const { searchId } = req.params;

//       const {
//         page = 1,
//         limit = 20,
//       } = req.query;

//       const result = await getHotelSearchResults({
//         searchId,
//         page,
//         limit,
//       });

//       return sendSuccess(
//         res,
//         "Hotel search results fetched successfully",
//         result
//       );
//     } catch (error) {
//       console.error(
//         "❌ HOTEL SEARCH RESULT ERROR:",
//         error
//       );

//       return sendError(
//         res,
//         error.message ||
//           "Unable to fetch hotel search results",
//         error.statusCode || 500
//       );
//     }
//   }
// );




import { asyncHandler } from "../../../../../middleware/asyncHandler.js";

import {
  sendSuccess,
  sendError,
} from "../../../../../utils/response/ApiResponse.js";

import {
  getHotelSearchResults,
} from "../service/hotelSearchResult.service.js";
import { getHotelErrorUserMessage } from "../../utils/hotelUserMessage.js";

export const getHotelSearchResultsController = asyncHandler(
  async (req, res) => {
    try {
      const { searchId } = req.params;

      const {
        page = 1,
        limit = 20,
        hotelId,
        hotelName,
        minPrice,
        maxPrice,
        priceBasis,
        priceBands,
        starRatings,
        starRating,
        amenities,
        minReviewRating,
        propertyType,
        chainName,
        availableOnly,
        isRecommended,
        freeCancellation,
        freeBreakfast,
        wifi,
        sortBy = "price",
        sortOrder = "asc",
      } = req.query;

      const result = await getHotelSearchResults({
        searchId,
        page,
        limit,
        hotelId,
        hotelName,
        minPrice,
        maxPrice,
        priceBasis,
        priceBands,
        starRatings: starRatings ?? starRating,
        amenities,
        minReviewRating,
        propertyType,
        chainName,
        availableOnly,
        isRecommended,
        freeCancellation,
        freeBreakfast,
        wifi,
        sortBy,
        sortOrder,
      });

      return sendSuccess(
        res,
        "Hotel search results fetched successfully",
        result
      );
    } catch (error) {

      return sendError(
        res,
        error.message || "Unable to fetch hotel search results",
        error.statusCode || 500,
        null,
        getHotelErrorUserMessage(error, "search")
      );
    }
  }
);
