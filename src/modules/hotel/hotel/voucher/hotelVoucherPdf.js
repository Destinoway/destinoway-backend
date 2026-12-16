import { detail, heading, note, paymentSummary, renderPdf, table } from "../../../../utils/bookingPdf.js";

const stayDetails = (doc, voucher) => {
  detail(doc, "Check-in", voucher.checkIn);
  detail(doc, "Check-out", voucher.checkOut);
  detail(doc, "Nights", voucher.nights);
  detail(doc, "Rooms", voucher.roomCount);
};

export const createHotelVoucherPdf = (voucher, logo) =>
  renderPdf("HOTEL VOUCHER", logo, (doc) => {
    detail(doc, "Booking ID", voucher.bookingRefNo);
    if (voucher.hotelConfirmationNumber) detail(doc, "Hotel confirmation no.", voucher.hotelConfirmationNumber);
    if (voucher.pnr) detail(doc, "PNR", voucher.pnr);
    if (voucher.voucherNumber) detail(doc, "Voucher no.", voucher.voucherNumber);

    heading(doc, voucher.hotelName);
    detail(doc, "Address", voucher.address);
    stayDetails(doc, voucher);

    if (voucher.roomTypes.length) {
      heading(doc, "Room details");
      table(
        doc,
        [["Room type", 285], ["Rooms", 60], ["Meal plan", 170]],
        voucher.roomTypes.map(({ name, count, boardBasis }) => [name, count, boardBasis ?? "-"]),
      );
    }

    heading(doc, "Guests");
    table(
      doc,
      [["Guest", 315], ["Type", 120], ["Room", 80]],
      voucher.guests.map(({ name, type, room }) => [name, type, room]),
    );

    if (voucher.specialRequest) {
      heading(doc, "Special request (depends on availability)");
      note(doc, voucher.specialRequest);
    }

    heading(doc, "At check-in");
    note(doc, "Please show this voucher and a valid photo ID for every adult guest. Check-in and check-out times are set by the hotel.");
  });

export const createHotelInvoicePdf = (voucher, logo) =>
  renderPdf("INVOICE", logo, (doc) => {
    detail(doc, "Booking ID", voucher.bookingRefNo);
    detail(doc, "Booked on", voucher.bookedOn);
    detail(doc, "Transaction ID", voucher.transactionId);

    heading(doc, "Billed to");
    detail(doc, "Name", voucher.contact.name);
    detail(doc, "Email", voucher.contact.email);
    detail(doc, "Phone", voucher.contact.phone);

    heading(doc, "Stay");
    detail(doc, "Hotel", voucher.hotelName);
    detail(doc, "Address", voucher.address);
    stayDetails(doc, voucher);

    paymentSummary(doc, voucher.charges, voucher.total);
  });
