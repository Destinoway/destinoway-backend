import { sendMail } from "../../config/mailer.js";
import { readBookingLogo } from "../../utils/bookingPdf.js";
import { publishNotification } from "../notification/notification.service.js";
import { createBookingEmailJob } from "./bookingEmailJob.js";
import { getRefundAlertEmail, getRefundInitiationHours } from "./cancellationConfig.js";
import { cancellationEmailTemplate, refundAlertTemplate } from "./cancellationEmail.template.js";

const sendWithLogo = async ({ to, subject, html }) =>
  sendMail({
    to: [to],
    subject,
    html,
    attachments: [{
      filename: "destinoway-logo.png",
      content: await readBookingLogo(),
      contentType: "image/png",
      cid: "destinoway-logo",
    }],
  });

// getNotice(booking) describes one cancelled booking for both emails:
// { bookingRefNo, email, name, title, message, details, confirmed, teamDetails }
export const createCancellationNotice = ({ Model, label, getNotice, notificationType }) => {
  const customerEmail = createBookingEmailJob({
    Model,
    field: "cancellationEmail",
    label: `${label} CANCELLATION EMAIL`,
    sendEmail: async (booking) => {
      const notice = await getNotice(booking);
      await sendWithLogo({
        to: notice.email,
        subject: `${notice.title} | ${notice.bookingRefNo}`,
        html: cancellationEmailTemplate({ ...notice, refundHours: getRefundInitiationHours() }),
      });
    },
  });

  const teamAlert = createBookingEmailJob({
    Model,
    field: "refundAlert",
    label: `${label} REFUND ALERT`,
    sendEmail: async (booking) => {
      const { bookingRefNo, confirmed, details, teamDetails } = await getNotice(booking);
      await sendWithLogo({
        to: getRefundAlertEmail(),
        subject: `${confirmed ? "Check refund" : "Check cancellation"} | ${label} | ${bookingRefNo}`,
        html: refundAlertTemplate({
          confirmed,
          details: [...details, ...teamDetails],
          refundHours: getRefundInitiationHours(),
        }),
      });
    },
  });

  // Never throws: a notification problem must not affect the cancellation.
  const notify = async (booking) => {
    try {
      const { bookingRefNo, title, message } = await getNotice(booking);
      await publishNotification(booking.userId, {
        title,
        body: `${message} If a refund is due, we will initiate it within ${getRefundInitiationHours()} hours.`,
        data: { type: notificationType, bookingRefNo },
      });
    } catch (error) {
      console.warn(`${label} cancellation notification could not be saved`, {
        bookingId: String(booking._id),
        code: error.code,
      });
    }
  };

  return {
    // Call once, when the supplier accepts the cancellation.
    cancelled: async (booking) => {
      await Promise.all([notify(booking), customerEmail.send(booking._id), teamAlert.send(booking._id)]);
    },
    // The supplier's answer is unclear, so only our team is told.
    unclear: (bookingId) => teamAlert.send(bookingId),
    sendPending: async () => {
      await customerEmail.sendPending();
      await teamAlert.sendPending();
    },
  };
};
