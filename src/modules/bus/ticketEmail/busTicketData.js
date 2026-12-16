import { formatAmount, formatIndiaDateTime, formatLocalDateTime } from "../../../utils/bookingFormat.js";
import { busCouponPricing } from "../payments/busCoupons.js";

const pointDetails = (point) => ({
  name: point?.name || "-",
  time: formatLocalDateTime(point?.time),
  address: [...new Set([point?.address, point?.landmark].map((item) => item?.trim()).filter(Boolean))]
    .join(", "),
});

// Customer-facing view of a booking. Keep supplier cost and markup out of it.
export const getBusTicketData = (booking) => {
  const passengers = Array.isArray(booking.passenger) ? booking.passenger : [booking.passenger];
  const seats = booking.seatName.split(",").map((seat) => seat.trim());
  const ticketBySeat = new Map((booking.seatTickets ?? []).map((ticket) => [ticket.seatName, ticket]));
  const journey = booking.journey ?? {};
  const { fareBreakdown } = busCouponPricing(booking);
  const money = (amount) => formatAmount(amount, booking.currency);

  return {
    bookingRefNo: booking.bookingRefNo,
    operatorReference: booking.bookingReferenceNo || "-",
    pnr: booking.supplierPnr || null,
    bookedOn: formatIndiaDateTime(booking.createdAt),
    source: journey.source || "-",
    destination: journey.destination || "-",
    operatorName: journey.operatorName || "-",
    busType: journey.busType || "-",
    journeyDate: formatLocalDateTime(booking.journeyDate),
    departure: formatLocalDateTime(journey.departureTime),
    arrival: formatLocalDateTime(journey.arrivalTime),
    boarding: pointDetails(journey.boardingPoint),
    dropping: pointDetails(journey.droppingPoint),
    passengers: passengers.map((passenger, index) => ({
      name: [passenger?.title, passenger?.firstName, passenger?.lastName].filter(Boolean).join(" "),
      age: passenger?.age ?? "-",
      seat: seats[index] ?? "-",
      ticketNumber: ticketBySeat.get(seats[index])?.ticketNumber ?? booking.ticketNumber ?? "-",
    })),
    contact: { email: booking.contact.email, phone: booking.contact.phone },
    paymentId: booking.razorpayPaymentId || "-",
    charges: [
      ["Ticket fare", money(fareBreakdown.ticketFare)],
      ...(fareBreakdown.gstAmount != null ? [["GST", money(fareBreakdown.gstAmount)]] : []),
      ...(fareBreakdown.couponDiscount > 0
        ? [[`Coupon discount${booking.couponCode ? ` (${booking.couponCode})` : ""}`, `- ${money(fareBreakdown.couponDiscount)}`]]
        : []),
    ],
    total: money(fareBreakdown.finalPayable),
  };
};
