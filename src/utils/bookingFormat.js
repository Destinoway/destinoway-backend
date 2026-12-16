const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Supplier times are local and have no timezone, so read the text directly
// instead of using Date, which could shift the time.
export const formatLocalDateTime = (value) => {
  const text = String(value ?? "").trim();
  if (!text) return "-";
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(text);
  if (!match || !MONTHS[match[2] - 1]) return text;
  const [, year, month, day, hour, minute] = match;
  const date = `${day} ${MONTHS[month - 1]} ${year}`;
  if (!hour) return date;
  return `${date}, ${String(hour % 12 || 12).padStart(2, "0")}:${minute} ${hour < 12 ? "AM" : "PM"}`;
};

export const formatAmount = (amount, currency = "INR") =>
  `${currency} ${Number(amount).toFixed(2)}`;

// Document timestamps are shown in India time.
export const formatIndiaDateTime = (date) =>
  formatLocalDateTime(new Date(new Date(date).getTime() + 5.5 * 60 * 60 * 1000).toISOString());
