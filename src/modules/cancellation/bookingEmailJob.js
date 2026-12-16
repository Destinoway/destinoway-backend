const MAX_ATTEMPTS = 5;
const STALE_SENDING_MS = 15 * 60 * 1000;

// Saved on a booking to ask for an email. The booking keeps the state, so a
// failed or interrupted email is retried and a sent one is never repeated.
export const pendingEmail = () => ({ status: "pending", attempts: 0, at: null });

export const createBookingEmailJob = ({ Model, field, label, sendEmail }) => {
  // "sending" is retried only when it is old, which means the server stopped
  // before it could save the result.
  const readyToSend = () => ({
    [`${field}.attempts`]: { $lt: MAX_ATTEMPTS },
    $or: [
      { [`${field}.status`]: { $in: ["pending", "failed"] } },
      { [`${field}.status`]: "sending", [`${field}.at`]: { $lt: new Date(Date.now() - STALE_SENDING_MS) } },
    ],
  });

  // Never throws: an email problem must not affect the cancellation.
  const send = async (bookingId) => {
    let attempt;
    try {
      const booking = await Model.findOneAndUpdate(
        { _id: bookingId, ...readyToSend() },
        {
          $set: { [`${field}.status`]: "sending", [`${field}.at`]: new Date() },
          $inc: { [`${field}.attempts`]: 1 },
        },
        { returnDocument: "after" },
      ).lean();
      if (!booking) return;
      attempt = {
        _id: bookingId,
        [`${field}.status`]: "sending",
        [`${field}.attempts`]: booking[field].attempts,
      };
      await sendEmail(booking);
      await Model.updateOne(attempt, { $set: { [`${field}.status`]: "sent", [`${field}.at`]: new Date() } });
    } catch (error) {
      console.error(`${label}: send failed`, { bookingId: String(bookingId), message: error.message });
      if (!attempt) return;
      await Model.updateOne(attempt, { $set: { [`${field}.status`]: "failed" } }).catch(() => {});
    }
  };

  const sendPending = async () => {
    const bookings = await Model.find(readyToSend()).select("_id").sort({ createdAt: -1 }).limit(20).lean();
    for (const { _id } of bookings) await send(_id);
  };

  return { send, sendPending };
};
