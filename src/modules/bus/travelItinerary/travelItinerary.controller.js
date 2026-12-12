import { asyncHandler } from "../../../middleware/asyncHandler.js";
import { sendSuccess } from "../../../utils/response/ApiResponse.js";
import { createBusTravelItineraryService } from "./travelItinerary.service.js";

export const createBusTravelItinerary = asyncHandler(async (req, res) => {
  const { tui, busServiceId, seatName, seatNames, buid, duid, passenger, passengers, contact } = req.body;
  const result = await createBusTravelItineraryService({
    tui: tui.trim(),
    busServiceId: busServiceId.trim(),
    seatNames: (seatNames ?? [seatName]).map((seat) => seat.trim()),
    buid,
    duid,
    passengers: (passengers ?? [passenger]).map((traveller) => ({
      ...traveller,
      firstName: traveller.firstName.trim(),
      lastName: (traveller.lastName ?? "").trim(),
    })),
    contact: { email: contact.email.trim(), phone: contact.phone },
    userId: req.user._id,
  });
  return sendSuccess(res, "Bus travel itinerary created", result);
});
