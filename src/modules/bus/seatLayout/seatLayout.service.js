import { getAkbarSeatLayout } from "./adapters/akbar/api/seatLayout.api.js";
import { mapAkbarSeatLayout } from "./adapters/akbar/mappers/seatLayout.mapper.js";
import { getBusPricingRates, quoteBusSeats } from "../busPricing.js";
import { getAkbarBusSearch } from "../search/adapters/akbar/api/search.api.js";
import { cacheCompletedBusSearch, getCachedBusSearch } from "../search/searchCache.js";

const getBusDetails = async ({ tui, busServiceId, providerCode, journeyDate }) => {
  try {
    let search = await getCachedBusSearch(tui);
    if (!search) {
      search = await getAkbarBusSearch(tui);
      await cacheCompletedBusSearch(search);
    }
    const bus = search.trips?.flatMap((trip) => trip.journey || []).find((item) =>
      String(item.busServiceId) === busServiceId &&
      item.provider === providerCode &&
      item.departureTime?.slice(0, 10) === journeyDate);
    if (!bus) return null;
    return {
      busServiceId,
      provider: bus.provider,
      operatorName: bus.operatorName ?? null,
      busType: bus.busType ?? null,
      from: bus.from ?? null,
      to: bus.to ?? null,
      departureTime: bus.departureTime,
      arrivalTime: bus.arrivalTime ?? null,
      durationMinutes: Number.isFinite(Number(bus.duration)) && bus.duration != null
        ? Number(bus.duration)
        : null,
    };
  } catch {
    return null;
  }
};

export const getBusSeatLayoutService = async ({ seatNames, ...params }) => {
  const [layout, rates, busDetails] = await Promise.all([
    getAkbarSeatLayout(params),
    getBusPricingRates(),
    getBusDetails(params),
  ]);
  const result = { ...mapAkbarSeatLayout(layout, rates), busDetails };
  if (seatNames === undefined) return result;

  const seats = seatNames.map((name) => layout.seats.find((seat) => seat.seatName === name));
  if (seats.some((seat) => !seat?.isAvailable)) {
    throw Object.assign(new Error("A selected seat is no longer available"), { statusCode: 409 });
  }

  const { ticketFare, gstAmount, seatFareBeforeCoupon } = quoteBusSeats(seats, rates);
  return { ...result, fareBreakdown: { ticketFare, gstAmount, seatFareBeforeCoupon } };
};
