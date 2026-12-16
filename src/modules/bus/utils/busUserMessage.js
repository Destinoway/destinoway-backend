// Messages that are safe to show to customers. The technical error stays in
// `message`; clients display `userMessage`.

const SUPPLIER_ERROR_STATUSES = [502, 504];

const DEFAULT_MESSAGE = "Something went wrong on our side. Please try again in a few minutes.";

// First match wins, so keep specific paths above general ones.
const MESSAGES_BY_PATH = [
  [/^\/stations\b/i, "We couldn't load the city list right now. Please try again."],
  [/^\/search\b/i, "We couldn't load buses right now. Please search again in a few minutes."],
  [/^\/seat-layout\b/i, "We couldn't load the seats for this bus. Please try again or choose another bus."],
  [/^\/amenities\b/i, "Amenities are not available for this bus right now."],
  [/^\/cancellation-policy\b/i, "We couldn't load the cancellation policy right now. Please try again."],
  [/^\/travel-itinerary\b/i, "We couldn't reserve your seats. You have not been charged. Please search again and reselect your seats."],
  [/^\/payments\/[^/]+\/cancel\b/i, "We couldn't confirm your cancellation. Please check your booking status before trying again."],
];

// Express error middleware: adds `userMessage` when the bus supplier failed.
export const addBusUserMessage = (error, req, _res, next) => {
  if (SUPPLIER_ERROR_STATUSES.includes(error?.statusCode) && !error.userMessage) {
    error.userMessage =
      MESSAGES_BY_PATH.find(([path]) => path.test(req.path))?.[1] ?? DEFAULT_MESSAGE;
  }
  next(error);
};

// After payment, supplier failures are returned as a booking status (HTTP 200)
// instead of an error. Returns null when there is nothing to tell the customer.
export const getBusBookingUserMessage = ({ paymentStatus, supplierStatus, cancellationStatus }) => {
  if (cancellationStatus === "unknown") {
    return "We couldn't confirm your cancellation yet. Please contact support if the status does not update.";
  }
  if (supplierStatus === "failed") {
    return paymentStatus === "refunded"
      ? "Your ticket could not be booked. Your payment has been refunded."
      : "Your ticket could not be booked. Your refund is being processed.";
  }
  if (["unknown", "pending_confirmation"].includes(supplierStatus)) {
    return "We received your payment, but your ticket is not confirmed yet. Please don't pay again. Check your booking status in a few minutes.";
  }
  return null;
};
