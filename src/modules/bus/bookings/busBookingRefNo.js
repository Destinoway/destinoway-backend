import { bookingRefNoPattern, generateBookingRefNo } from "../../../utils/id/bookingRefNo.util.js";
import BusBooking from "../payments/busBooking.model.js";

export const busBookingIdFilter = (id) => {
  if (bookingRefNoPattern.test(id)) return { bookingRefNo: id };
  if (/^[a-f0-9]{24}$/i.test(id)) return { _id: id };
  throw Object.assign(new Error("Invalid bus booking ID"), { statusCode: 400 });
};

export const ensureBusBookingRefNo = async (booking) => {
  if (booking.bookingRefNo) return booking.bookingRefNo;

  for (let attempt = 0; attempt < 5; attempt++) {
    const bookingRefNo = generateBookingRefNo(booking.createdAt);
    try {
      const updated = await BusBooking.findOneAndUpdate(
        { _id: booking._id, bookingRefNo: { $exists: false } },
        { $set: { bookingRefNo } },
        { returnDocument: "after", timestamps: false, projection: { bookingRefNo: 1 } },
      ).lean();
      if (updated) return updated.bookingRefNo;

      const existing = await BusBooking.findById(booking._id).select("bookingRefNo").lean();
      if (existing?.bookingRefNo) return existing.bookingRefNo;
      throw Object.assign(new Error("Bus booking not found"), { statusCode: 404 });
    } catch (error) {
      if (error.code !== 11000 || !error.keyPattern?.bookingRefNo) throw error;
    }
  }
  throw Object.assign(new Error("Could not assign a bus booking reference"), { statusCode: 503 });
};
