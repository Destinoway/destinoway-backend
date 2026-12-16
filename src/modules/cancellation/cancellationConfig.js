// Refunds are started by our team, so only promise a time the team can keep.
export const getRefundInitiationHours = () => {
  const hours = Number(process.env.REFUND_INITIATION_HOURS);
  return Number.isInteger(hours) && hours > 0 ? hours : 48;
};

// Our inbox that is told about every cancellation that may need a refund.
export const getRefundAlertEmail = () =>
  process.env.REFUND_ALERT_EMAIL?.trim() || "info@destinoway.com";
