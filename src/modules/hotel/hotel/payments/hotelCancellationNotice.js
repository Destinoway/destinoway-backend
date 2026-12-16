import { createCancellationNotice } from "../../../cancellation/cancellationNotice.js";
import HotelItinerary from "../itinerary/hotelItinerary.model.js";
import { getHotelVoucherData } from "../voucher/hotelVoucherData.js";
import HotelPaymentTransaction from "./models/hotelPaymentTransaction.model.js";

export const hotelCancellationNotice = createCancellationNotice({
  Model: HotelItinerary,
  label: "HOTEL",
  notificationType: "hotel_booking_cancelled",
  getNotice: async (document) => {
    const booking = document.toObject?.() ?? document;
    const voucher = getHotelVoucherData(booking);
    const payment = await HotelPaymentTransaction.findOne({ transactionId: booking.paymentTransactionId })
      .select("gateway gatewayPaymentId")
      .lean();
    return {
      bookingRefNo: voucher.bookingRefNo,
      email: voucher.contact.email,
      name: voucher.contact.name,
      title: "Hotel booking cancelled",
      message: `Your booking at ${voucher.hotelName} has been cancelled.`,
      confirmed: booking.cancellationStatus === "cancelled",
      details: [
        ["Booking ID", voucher.bookingRefNo],
        ["Hotel", voucher.hotelName],
        ["Check-in", voucher.checkIn],
        ["Check-out", voucher.checkOut],
        ["Rooms", voucher.roomCount],
        ["Amount paid", voucher.total],
      ],
      teamDetails: [
        ["Customer", `${voucher.contact.email}, ${voucher.contact.phone}`],
        ["Payment", payment ? `${payment.gateway}: ${payment.gatewayPaymentId ?? "-"}` : "-"],
        ["Supplier transaction ID", booking.transactionId ?? "-"],
        ["Cancellation ID", booking.cancellationId || "-"],
        ["Supplier message", booking.cancellationError || "-"],
      ],
    };
  },
});
