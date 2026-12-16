import { formatAmount, formatIndiaDateTime, formatLocalDateTime } from "../../../../utils/bookingFormat.js";
import { normalizeHotelDate } from "../utils/hotelDate.js";

const stayDate = (value) => {
  try {
    return normalizeHotelDate(value);
  } catch {
    return null;
  }
};

const addressText = (address) => {
  if (!address || typeof address !== "object") return address || "-";
  const { line1, line2, city, state, postalCode, country } = address;
  return [line1, line2, city, state, postalCode, country]
    .filter((part) => typeof part === "string" && part.trim())
    .join(", ") || "-";
};

const guestName = ({ title, firstName, middleName, lastName }) =>
  [title, firstName, middleName, lastName].filter(Boolean).join(" ");

const roomTypes = (booking) => {
  const verified = booking.verifiedPrice?.roomGroup ?? [];
  const rooms = booking.priceVerificationSnapshot?.pricing?.rooms ?? [];
  return Array.from({ length: Math.max(verified.length, rooms.length) }, (_, index) => ({
    name: rooms[index]?.name ?? verified[index]?.room?.name ?? "Room",
    count: rooms[index]?.roomCount ?? verified[index]?.roomCount ?? 1,
    boardBasis: rooms[index]?.boardBasis ?? verified[index]?.boardBasis?.description ?? null,
  }));
};

const charges = (price, couponCode, money) => {
  const total = Number(price.total);
  const discount = Number(price.couponDiscount) || 0;
  const taxes = (price.roomGroups ?? []).reduce(
    (sum, group) => sum + (Number(group.customerPrice?.["platform&servicetax"]) || 0),
    0,
  );
  return [
    ["Room charges", money(total + discount - taxes)],
    ...(taxes > 0 ? [["Taxes and fees", money(taxes)]] : []),
    ...(discount > 0
      ? [[`Coupon discount${couponCode ? ` (${couponCode})` : ""}`, `- ${money(discount)}`]]
      : []),
  ];
};

// Customer-facing view of a booking. Keep supplier cost and markup out of it.
export const getHotelVoucherData = (booking) => {
  const checkIn = stayDate(booking.stay?.checkIn);
  const checkOut = stayDate(booking.stay?.checkOut);
  const contact = booking.contactInfo ?? {};
  const supplier = booking.supplierBookingDetails ?? {};
  const price = booking.price ?? {};
  const money = (amount) => formatAmount(amount, price.currency ?? "INR");
  const guests = (booking.rooms ?? []).flatMap((room, index) => [
    ...(room.adults ?? []).map((guest) => ({ room: index + 1, name: guestName(guest), type: "Adult" })),
    ...(room.children ?? []).map((guest) => ({
      room: index + 1,
      name: guestName(guest),
      type: `Child (${guest.age} years)`,
    })),
  ]);

  return {
    bookingRefNo: booking.bookingRefNo,
    bookedOn: formatIndiaDateTime(booking.createdAt),
    hotelConfirmationNumber: supplier.confirmationNumber || supplier.bookingConfirmationId || null,
    pnr: supplier.crsPnr || null,
    voucherNumber: supplier.voucherNumber || null,
    hotelName: booking.hotel?.name || "Hotel",
    address: addressText(booking.hotel?.address),
    checkIn: formatLocalDateTime(checkIn),
    checkOut: formatLocalDateTime(checkOut),
    nights: checkIn && checkOut ? Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000) : "-",
    roomCount: booking.rooms?.length ?? 0,
    roomTypes: roomTypes(booking),
    guests,
    specialRequest: booking.specialServiceRequest?.trim() || null,
    contact: { name: guestName(contact), email: contact.email || "-", phone: contact.mobile || "-" },
    transactionId: booking.paymentTransactionId || "-",
    charges: charges(price, booking.offer?.couponCode, money),
    total: money(price.total),
  };
};
