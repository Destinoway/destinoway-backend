import { getAkbarSeatLayout } from "./adapters/akbar/api/seatLayout.api.js";
import { mapAkbarSeatLayout } from "./adapters/akbar/mappers/seatLayout.mapper.js";
import { getBusPricingRates, quoteBusSeats } from "../busPricing.js";

export const getBusSeatLayoutService = async ({ seatNames, ...params }) => {
  const [layout, rates] = await Promise.all([getAkbarSeatLayout(params), getBusPricingRates()]);
  const result = mapAkbarSeatLayout(layout, rates);
  if (seatNames === undefined) return result;

  const seats = seatNames.map((name) => layout.seats.find((seat) => seat.seatName === name));
  if (seats.some((seat) => !seat?.isAvailable)) {
    throw Object.assign(new Error("A selected seat is no longer available"), { statusCode: 409 });
  }

  const { ticketFare, gstAmount, seatFareBeforeCoupon } = quoteBusSeats(seats, rates);
  return { ...result, fareBreakdown: { ticketFare, gstAmount, seatFareBeforeCoupon } };
};
