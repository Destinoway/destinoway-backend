import { GetObjectCommand } from "@aws-sdk/client-s3";
import { sendMail } from "../../../config/mailer.js";
import { s3 } from "../../../config/s3.config.js";

const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (character) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });

const formatPrice = (value) =>
  typeof value === "number" ? `₹${value.toFixed(2)}` : "To be confirmed";

const formatAddress = (address) =>
  [
    address.flatHouse,
    address.streetArea,
    address.landmark,
    address.city,
    address.state,
    address.pinCode,
  ]
    .filter(Boolean)
    .map(escapeHtml)
    .join(", ");

const createProductsHtml = (products = []) => {
  if (!products.length) {
    return "<p>No catalogue products selected. Please review the attached prescription.</p>";
  }

  const rows = products
    .map(({ quantity, productSnapshot = {} }) => {
      const image = productSnapshot.imageUrl
        ? `<a href="${escapeHtml(productSnapshot.imageUrl)}">View product image</a>`
        : "—";

      return `<tr>
        <td style="padding:10px;border:1px solid #dce5df">${escapeHtml(productSnapshot.name)}</td>
        <td style="padding:10px;border:1px solid #dce5df">${escapeHtml(productSnapshot.packSize)}</td>
        <td style="padding:10px;border:1px solid #dce5df;text-align:center">${escapeHtml(quantity)}</td>
        <td style="padding:10px;border:1px solid #dce5df">${formatPrice(productSnapshot.indicativePrice)}</td>
        <td style="padding:10px;border:1px solid #dce5df">${image}</td>
      </tr>`;
    })
    .join("");

  return `<table style="width:100%;border-collapse:collapse">
    <thead><tr>
      <th style="padding:10px;border:1px solid #dce5df;text-align:left">Product</th>
      <th style="padding:10px;border:1px solid #dce5df;text-align:left">Pack size</th>
      <th style="padding:10px;border:1px solid #dce5df">Quantity</th>
      <th style="padding:10px;border:1px solid #dce5df;text-align:left">Indicative price</th>
      <th style="padding:10px;border:1px solid #dce5df;text-align:left">Image</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
};

const createPrescriptionAttachments = async (uploads) =>
  Promise.all(
    uploads.map(async (upload, index) => {
      const object = await s3.send(
        new GetObjectCommand({
          Bucket: process.env.AWS_S3_BUCKET,
          Key: upload.s3Key,
        }),
      );

      if (!object.Body?.transformToByteArray) {
        throw new Error("Prescription image could not be read from storage");
      }

      const extension = upload.contentType === "image/png" ? "png" : "jpg";
      const content = Buffer.from(await object.Body.transformToByteArray());

      return {
        filename: `Prescription-${index + 1}.${extension}`,
        content,
        contentType: upload.contentType,
      };
    }),
  );

export const sendMedicineRequestEmail = async (request, prescriptionUploads) => {
  const recipient =
    process.env.MEDICINE_PARTNER_EMAIL?.trim() ||
    "himanshu.sharma@destinoway.com";
  const attachments = await createPrescriptionAttachments(prescriptionUploads);
  const fullName = escapeHtml(request.customerName);
  const mobile = escapeHtml(
    `${request.mobileCountryCode || ""} ${request.mobile}`,
  );
  const customerEmail = escapeHtml(request.email);
  const requestCode = escapeHtml(request.requestCode);
  const customerNote = request.customerNote
    ? `<p><strong>Customer note:</strong> ${escapeHtml(request.customerNote)}</p>`
    : "";
  const deliveryNote = request.deliveryAddress.deliveryNote
    ? `<p><strong>Delivery note:</strong> ${escapeHtml(request.deliveryAddress.deliveryNote)}</p>`
    : "";
  const prescriptionNote = attachments.length
    ? `<p>${attachments.length} prescription image(s) are attached to this email.</p>`
    : "<p>No prescription images were attached to this request.</p>";

  await sendMail({
    to: recipient,
    subject: `New medicine request ${requestCode}`,
    html: `<div style="font-family:Arial,sans-serif;color:#17231e;line-height:1.5">
      <h2>New medicine request</h2>
      <p><strong>Request ID:</strong> ${requestCode}</p>
      <p><strong>Status:</strong> ${escapeHtml(request.status)}</p>
      <h3>Customer contact</h3>
      <p><strong>Name:</strong> ${fullName}<br>
      <strong>Email:</strong> ${customerEmail}<br>
      <strong>Mobile:</strong> ${mobile}</p>
      <h3>Delivery address</h3>
      <p>${formatAddress(request.deliveryAddress)}</p>
      ${deliveryNote}
      <h3>Requested products</h3>
      ${createProductsHtml(request.products)}
      <h3>Prescription</h3>
      ${prescriptionNote}
      ${customerNote}
    </div>`,
    attachments,
  });
};
