import { busMinorUnits, quoteBusSeats } from "../../../../busPricing.js";

const startingFare = (fare, rates) => {
  const seatFare = fare?.fare;
  const baseInPaise = busMinorUnits(seatFare);
  if (!Number.isSafeInteger(baseInPaise) || baseInPaise <= 0) return null;
  return quoteBusSeats([{ fare: { seatFare } }], rates).seatFareBeforeCoupon;
};

export const mapAkbarBusSearch = (response, rates) => {
  const buses = (Array.isArray(response.trips) ? response.trips : [])
    .flatMap((trip) => Array.isArray(trip?.journey) ? trip.journey : [])
    .map((bus) => ({
      busServiceId: bus.busServiceId,
      provider: bus.provider,
      operatorName: bus.operatorName,
      operatorId: bus.operatorId,
      busType: bus.busType,
      from: bus.from,
      to: bus.to,
      departureTime: bus.departureTime,
      arrivalTime: bus.arrivalTime,
      durationMinutes: Number(bus.duration),
      availableSeats: bus.availableSeats,
      customerFare: startingFare(bus.fare, rates),
      refundable: bus.refundable,
      partialCancellation: bus.partialCancellation,
      zeroCancellation: bus.zeroCancellation,
      pickups: bus.pickups || [],
      dropoffs: bus.dropoffs || [],
    }));

  return {
    tui: response.tui,
    completed: response.completed === true || String(response.completed).toLowerCase() === "true",
    buses,
    notices: response.notices || [],
  };
};
