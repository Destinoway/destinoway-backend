import { randomUUID } from "node:crypto";
import { getHotelErrorUserMessage } from "../utils/hotelUserMessage.js";
import { searchDestinationService } from "./destination.service.js";

export const searchDestination = async (req, res) => {
  try {
    const { searchInput } = req.body;

    if (typeof searchInput !== "string" || !searchInput.trim()) {
      return res.status(400).json({
        success: false,
        message: "Search input is required",
      });
    }

    const data = await searchDestinationService(searchInput.trim(), {
      correlationId: randomUUID(),
    });

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {

    return res.status(500).json({
      success: false,
      message: "Unable to search destination",
      userMessage: getHotelErrorUserMessage(error, "destination"),
    });
  }
};
