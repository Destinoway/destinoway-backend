import { randomInt } from "node:crypto";

export const generateBookingRefNo = (date = new Date()) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const randomNumber = String(randomInt(10_000_000, 100_000_000));
  return `DW-${year}-${month}-${randomNumber}`;
};

export const bookingRefNoPattern = /^DW-\d{4}-(0[1-9]|1[0-2])-\d{8}$/;
