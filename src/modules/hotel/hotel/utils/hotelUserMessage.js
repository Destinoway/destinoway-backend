// Messages that are safe to show to customers. The technical error stays in
// `message`; clients display `userMessage`.

const DEFAULT_MESSAGE = "Something went wrong on our side. Please try again in a few minutes.";

const ERROR_MESSAGES = {
  destination: "We couldn't load destinations right now. Please try again.",
  search: "We couldn't load hotels right now. Please search again in a few minutes.",
  details: "We couldn't load this hotel's details. Please try again or choose another hotel.",
  rooms: "We couldn't load the rooms for this hotel. Please try again or choose another hotel.",
  price: "We couldn't confirm the latest price for this room. Please try again or choose another room.",
  itinerary: "We couldn't reserve your room. You have not been charged. Please try again or choose another room.",
  verifyPayment: "We couldn't confirm your payment yet. If money was deducted, please don't pay again. Check your booking status in a few minutes.",
  cancel: "We couldn't confirm your cancellation. Please check your booking status before trying again.",
};

// Supplier errors often reach the controllers without a statusCode (HTTP 500).
// Validation errors (4xx) already have a readable message, so they return null
// unless the text is about the supplier.
export const getHotelErrorUserMessage = (error, action) => {
  const isCustomerError = error?.statusCode >= 400 && error.statusCode < 500;
  if (isCustomerError && !/akbar|supplier/i.test(error.message)) return null;
  return ERROR_MESSAGES[action] ?? DEFAULT_MESSAGE;
};

// For controllers that forward errors to the shared errorHandler.
export const withHotelUserMessage = (error, action) => {
  const userMessage = getHotelErrorUserMessage(error, action);
  if (userMessage) error.userMessage = userMessage;
  return error;
};

// The search runs in the background, so its failure is a status, not an error.
export const getHotelSearchUserMessage = ({ status, availableHotels }) =>
  status === "failed" && !availableHotels ? ERROR_MESSAGES.search : null;

// After payment, supplier failures are returned as a booking status (HTTP 200).
export const getHotelBookingUserMessage = ({
  paymentStatus,
  supplierBookingStatus,
  cancellationStatus,
}) => {
  if (cancellationStatus === "failed") {
    return "We couldn't cancel your booking. Please contact support for help.";
  }
  if (cancellationStatus === "unknown") {
    return "We couldn't confirm your cancellation yet. Please contact support if the status does not update.";
  }
  if (supplierBookingStatus === "failed") {
    return paymentStatus === "refunded"
      ? "Your hotel could not be booked. Your payment has been refunded."
      : "Your hotel could not be booked. Your refund is being processed.";
  }
  if (supplierBookingStatus === "unknown") {
    return "We received your payment, but your hotel booking is not confirmed yet. Please don't pay again. Check your booking status in a few minutes.";
  }
  return null;
};
