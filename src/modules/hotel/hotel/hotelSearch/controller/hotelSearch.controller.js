import crypto from "crypto";

import { asyncHandler } from "../../../../../middleware/asyncHandler.js";

import {
  sendSuccess,
  sendError,
} from "../../../../../utils/response/ApiResponse.js";

import {
  searchHotels,
} from "../service/hotelSearch.service.js";
import {
  getHotelErrorUserMessage,
  getHotelSearchUserMessage,
} from "../../utils/hotelUserMessage.js";


// =========================================================
// HOTEL SEARCH
// =========================================================

export const searchHotelsController =
  asyncHandler(async (req, res) => {
    try {
      // =====================================================
      // GET ANONYMOUS SEARCH SESSION ID
      // =====================================================

      let searchSessionId =
        req.headers[
          "x-search-session-id"
        ];

      // Express header can technically be an array
      if (Array.isArray(searchSessionId)) {
        searchSessionId =
          searchSessionId[0];
      }

      // =====================================================
      // IF FIRST SEARCH → CREATE SESSION ID
      // =====================================================

      if (!searchSessionId) {
        searchSessionId =
          crypto.randomUUID();
      }

      // =====================================================
      // START SEARCH
      // =====================================================

      const result =
        await searchHotels({
          payload: req.body,
          searchSessionId,
        });

      // Send session ID back to frontend
      // so it can reuse it for next search.
      res.setHeader(
        "X-Search-Session-Id",
        searchSessionId
      );

      const search = { ...result, userMessage: getHotelSearchUserMessage(result) };
      // Clients still read the search from `message`, where it was sent by
      // mistake. Once they all read `data`, send a text message here instead.
      return sendSuccess(res, search, search);
    } catch (error) {

      return sendError(
        res,
        error.message ||
          "Hotel search failed",
        500,
        null,
        getHotelErrorUserMessage(error, "search")
      );
    }
  });