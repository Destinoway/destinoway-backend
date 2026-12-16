import { busCouponPricing } from "../payments/busCoupons.js";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Supplier times are local and have no timezone, so read the text directly
// instead of using Date, which could shift the time.
export const formatBusDateTime = (value) => {
  const text = String(value ?? "").trim();
  if (!text) return "-";
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(text);
  if (!match || !MONTHS[match[2] - 1]) return text;
  const [, year, month, day, hour, minute] = match;
  const date = `${day} ${MONTHS[month - 1]} ${year}`;
  if (!hour) return date;
  return `${date}, ${String(hour % 12 || 12).padStart(2, "0")}:${minute} ${hour < 12 ? "AM" : "PM"}`;
};

export const formatBusAmount = (amount, currency = "INR") =>
  `${currency} ${Number(amount).toFixed(2)}`;

const pointDetails = (point) => ({
  name: point?.name || "-",
  time: formatBusDateTime(point?.time),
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
  const money = (amount) => formatBusAmount(amount, booking.currency);

  return {
    bookingRefNo: booking.bookingRefNo,
    operatorReference: booking.bookingReferenceNo || "-",
    pnr: booking.supplierPnr || null,
    bookedOn: formatBusDateTime(
      new Date(booking.createdAt.getTime() + 5.5 * 60 * 60 * 1000).toISOString(),
    ),
    source: journey.source || "-",
    destination: journey.destination || "-",
    operatorName: journey.operatorName || "-",
    busType: journey.busType || "-",
    journeyDate: formatBusDateTime(booking.journeyDate),
    departure: formatBusDateTime(journey.departureTime),
    arrival: formatBusDateTime(journey.arrivalTime),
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
