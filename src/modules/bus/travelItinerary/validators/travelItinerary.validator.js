const badRequest = (res, message) => res.status(400).json({ success: false, message, data: null, meta: null });
const text = (value, max) => typeof value === "string" && value.trim().length > 0 && value.length <= max;

export const validateBusTravelItinerary = (req, res, next) => {
  const { tui, busServiceId, seatName, seatNames, buid, duid, passenger, passengers, contact } = req.body || {};
  if (!text(tui, 250) || !text(busServiceId, 150)) return badRequest(res, "tui and busServiceId are required");
  const seats = seatNames === undefined ? [seatName] : seatNames;
  const travellers = passengers === undefined ? [passenger] : passengers;
  if (!Array.isArray(seats) || !seats.length || !seats.every((seat) => text(seat, 30) && !seat.includes(","))) {
    return badRequest(res, "provide a seat name or an array of seat names");
  }
  if (new Set(seats.map((seat) => seat.trim())).size !== seats.length) return badRequest(res, "seat names must be unique");
  if (!Array.isArray(travellers) || travellers.length !== seats.length) return badRequest(res, "provide one passenger per seat");
  if (![buid, duid].every((value) => (typeof value === "string" && /^\d+$/.test(value)) || (Number.isSafeInteger(value) && value > 0))) return badRequest(res, "buid and duid must be positive IDs");
  const validPassenger = (passenger) => typeof passenger?.title === "string" && ["MR", "MS", "MRS"].includes(passenger.title.toUpperCase()) &&
    text(passenger.firstName, 80) && (passenger.lastName === undefined || (typeof passenger.lastName === "string" && passenger.lastName.length <= 80)) &&
    Number.isInteger(passenger.age) && passenger.age >= 12 && passenger.age <= 120;
  if (!travellers.every(validPassenger)) return badRequest(res, "valid adult passenger details are required");
  if (!contact || !text(contact.email, 254) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email) || !/^\d{10}$/.test(contact.phone)) return badRequest(res, "valid email and 10-digit phone are required");
  next();
};
