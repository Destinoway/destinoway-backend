// Suppliers email vouchers and alerts to the contact address we send them.
// SUPPLIER_CONTACT_EMAIL decides which of our inboxes receives those emails.
// Never fall back to the customer's address: they get our own email instead.
const DEFAULT_EMAIL = "info@destinoway.com";

export const getSupplierContactEmail = () =>
  process.env.SUPPLIER_CONTACT_EMAIL?.trim() || DEFAULT_EMAIL;
