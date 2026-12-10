import HotelItinerary from "../itinerary/hotelItinerary.model.js";
import { normalizeHotelDate } from "../utils/hotelDate.js";

const totalStayNights = (stay) => {
  try {
    const checkIn = Date.parse(normalizeHotelDate(stay?.checkIn));
    const checkOut = Date.parse(normalizeHotelDate(stay?.checkOut));
    return checkOut >= checkIn ? (checkOut - checkIn) / 86_400_000 : null;
  } catch {
    return null;
  }
};

const bookingHistoryFields = (booking) => ({
  confirmationNumber: booking.supplierBookingDetails?.confirmationNumber ?? null,
  totalNights: totalStayNights(booking.stay),
});

export const getHotelRequeryByUserService = async (
  userId,
  bookingRefNo,
  status
) => {
  // Price verification also creates itineraries. Those drafts are not bookings
  // and have no bookingRefNo until CreateItinerary starts.
  const query = {
    userId,
    itineraryStatus: { $ne: "draft" },
    bookingRefNo: { $type: "string", $ne: "" },
  };

  if (bookingRefNo) {
    query.$or = [
      { bookingRefNo },
      { transactionId: bookingRefNo },
      { "supplierBookingDetails.bookingConfirmationId": bookingRefNo },
      { "supplierBookingDetails.confirmationNumber": bookingRefNo },
    ];
  }

  if (status) {
    query.supplierBookingStatus = status;
  }

  const bookings = await HotelItinerary.find(query)
    .sort({ createdAt: -1 })
    .lean();

  if (!bookings.length && bookingRefNo) {
    const error = new Error("Booking not found");
    error.statusCode = 404;
    throw error;
  }

  const response = bookings.map((booking) => {
    const details = booking.supplierBookingDetails ?? {};

    return {
      hotelName: booking.hotel?.name ?? null,
      status:
        details.bookingStatus ?? booking.supplierBookingStatus ?? null,
      starRating: booking.hotel?.starRating ?? null,
      bookingRefNo: booking.bookingRefNo ?? null,
      checkInDate: booking.stay?.checkIn ?? null,
      checkOutDate: booking.stay?.checkOut ?? null,
      address: booking.hotel?.address ?? null,
      ...bookingHistoryFields(booking),
    };
  });

  return bookingRefNo ? response[0] : response;
};

export const getHotelBookingByUserService = async (userId, bookingRefNo) => {
  const isBookingRefNo = /^DW-\d{4}-(0[1-9]|1[0-2])-\d{8}$/.test(bookingRefNo);
  if (!isBookingRefNo) {
    const error = new Error("Valid bookingRefNo is required");
    error.statusCode = 400;
    throw error;
  }

  const booking = await HotelItinerary.findOne({
    userId,
    bookingRefNo,
  })
    .select("-__v -itineraryResponse -supplierBookingResponse")
    .lean();

  if (!booking) {
    const error = new Error("Booking not found");
    error.statusCode = 404;
    throw error;
  }

  return { ...booking, ...bookingHistoryFields(booking) };
};
