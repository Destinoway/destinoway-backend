import { publishNotification } from "../../notification/notification.service.js";

// Shown on locked screens, so the text never names a medicine or a prescription.
const MESSAGES = {
  pending: ["Request received", "We received your request. Our pharmacy team will contact you shortly."],
  awaiting_customer: ["Your quotation is ready", "Open the app to review the price and confirm your order."],
  on_hold: ["Your order is on hold", "We need more information to continue. Open the app to see the details."],
  confirmed: ["Order confirmed", "Your order is confirmed and will be prepared soon."],
  preparing: ["Order is being prepared", "We are preparing your order for delivery."],
  dispatched: ["Order dispatched", "Your order is on its way."],
  delivered: ["Order delivered", "Your order has been delivered. Thank you for choosing DestinoWay."],
  cancelled: ["Order cancelled", "Your order was cancelled. Open the app to see the details."],
  rejected: ["Order could not be accepted", "We could not accept your order. Open the app to see the details."],
};

// Never throws: a notification problem must not affect the order.
export const notifyMedicineCustomer = async ({ customerId, requestCode, status }) => {
  const [title, body] = MESSAGES[status] ?? [];
  if (!title) return;
  try {
    await publishNotification(customerId, {
      title,
      body,
      data: { type: "medicine_request", requestCode, status },
    });
  } catch (error) {
    console.warn("Medicine order notification could not be saved", { requestCode, code: error.code });
  }
};
