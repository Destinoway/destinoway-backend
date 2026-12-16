import { publishNotification } from "../../notification/notification.service.js";
import { ensureBusBookingRefNo } from "../bookings/busBookingRefNo.js";

// Never throws: a notification problem must not affect a confirmed booking.
export const notifyBusBookingConfirmed = async (booking) => {
  try {
    const bookingRefNo = await ensureBusBookingRefNo(booking);
    const { source, destination } = booking.journey ?? {};
    const route = source && destination ? ` from ${source} to ${destination}` : "";
    await publishNotification(booking.userId, {
      title: "Bus ticket confirmed",
      body: `Your bus ticket${route} is confirmed. Open the app to view your booking.`,
      data: { type: "bus_booking_confirmed", bookingRefNo },
    });
  } catch (error) {
    console.warn("Bus booking confirmation notification could not be saved", {
      bookingId: String(booking._id),
      code: error.code,
    });
  }
};
