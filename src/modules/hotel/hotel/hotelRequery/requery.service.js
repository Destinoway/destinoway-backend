import HotelItinerary from "../itinerary/hotelItinerary.model.js";
import { normalizeHotelDate } from "../utils/hotelDate.js";
import { hotelRoomImages } from "../utils/hotelRoomImages.js";

const totalStayNights = (stay) => {
  try {
    const checkIn = Date.parse(normalizeHotelDate(stay?.checkIn));
    const checkOut = Date.parse(normalizeHotelDate(stay?.checkOut));
    return checkOut >= checkIn ? (checkOut - checkIn) / 86_400_000 : null;
  } catch {
    return null;
  }
};

const bookingRoomDetails = (booking) => {
  const verified = Array.isArray(booking.verifiedPrice?.roomGroup) ? booking.verifiedPrice.roomGroup : [];
  const snapshots = Array.isArray(booking.priceVerificationSnapshot?.pricing?.rooms)
    ? booking.priceVerificationSnapshot.pricing.rooms
    : [];
  const priceGroups = Array.isArray(booking.price?.roomGroups) ? booking.price.roomGroups : [];
  const groupCount = Math.max(verified.length, snapshots.length, priceGroups.length);
  return Array.from({ length: groupCount }, (_, index) => {
    const group = verified[index];
    const snapshot = snapshots[index];
    const room = group?.room;
    const savedImages = hotelRoomImages(snapshot?.images);
    const images = savedImages.length ? savedImages : hotelRoomImages(room?.images);
    return {
      roomGroupId: group?.id ?? priceGroups[index]?.roomGroupId ?? null,
      roomId: room?.id ?? priceGroups[index]?.roomId ?? null,
      name: snapshot?.name ?? room?.standardRoomName ?? room?.name ?? null,
      description: snapshot?.description ?? room?.description ?? null,
      roomCount: snapshot?.roomCount ?? group?.roomCount ?? priceGroups[index]?.roomCount ?? 1,
      type: room?.type ?? null,
      area: room?.area ?? null,
      views: room?.views ?? [],
      smokingAllowed: room?.smokingAllowed ?? null,
      beds: snapshot?.beds ?? room?.beds ?? [],
      facilities: snapshot?.facilities ?? (Array.isArray(room?.facilities) ? room.facilities : [])
        .map((facility) => typeof facility === "string" ? facility : facility?.name)
        .filter(Boolean),
      boardBasis: snapshot?.boardBasis ?? group?.boardBasis?.description ?? null,
      occupancies: snapshot?.occupancies ?? group?.occupancies ?? [],
      refundable: snapshot?.refundable ?? group?.refundable ?? null,
      image: images[0]?.url ?? null,
      images,
    };
  });
};

const bookingHistoryFields = (booking) => ({
  confirmationNumber: booking.supplierBookingDetails?.confirmationNumber ?? null,
  totalNights: totalStayNights(booking.stay),
  roomDetails: bookingRoomDetails(booking),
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
