import BusMarkup, { busMarkupSettingsId } from "./busMarkup.model.js";

export const busMinorUnits = (amount) => Math.round(Number(amount) * 100);

const readRate = (name, fallback) => {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isFinite(value) || value < 0 || !Number.isSafeInteger(busMinorUnits(value))) {
    throw Object.assign(new Error(`Invalid bus pricing configuration: ${name}`), { statusCode: 503 });
  }
  return value;
};

export const getBusMarkup = async (settings) => {
  const markup = settings ?? await BusMarkup.findById(busMarkupSettingsId).lean();
  return {
    flatMarkup: markup?.flatMarkup ?? readRate("BUS_MARKUP_FLAT_INR", 0),
    markupPercent: markup?.markupPercent ?? readRate("BUS_MARKUP_PERCENT", 0),
  };
};

export const getBusPricingRates = async () => ({
  ...await getBusMarkup(),
  gstPercent: readRate("BUS_GST_PERCENT", 5),
});

export const quoteBusSeats = (seats, rates) => {
  let ticketFareInPaise = 0;
  let markupInPaise = 0;
  for (const seat of seats) {
    const baseFare = busMinorUnits(seat.fare?.seatFare);
    if (!Number.isSafeInteger(baseFare) || baseFare <= 0) {
      throw Object.assign(new Error("Supplier did not return a valid pre-tax seat fare"), { statusCode: 502 });
    }
    const seatMarkup = busMinorUnits(rates.flatMarkup) + Math.round(baseFare * rates.markupPercent / 100);
    markupInPaise += seatMarkup;
    ticketFareInPaise += baseFare + seatMarkup;
  }
  const gstInPaise = Math.round(ticketFareInPaise * rates.gstPercent / 100);
  return {
    ticketFare: ticketFareInPaise / 100,
    markupAmount: markupInPaise / 100,
    gstAmount: gstInPaise / 100,
    seatFareBeforeCoupon: (ticketFareInPaise + gstInPaise) / 100,
  };
};
