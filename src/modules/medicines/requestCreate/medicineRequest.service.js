import { randomInt } from "node:crypto";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import mongoose from "mongoose";
import ApiError from "../../../utils/response/ApiError.js";
import { queryBuilder } from "../../../utils/queryBuilder.js";
import { s3 } from "../../../config/s3.config.js";
import MedicineProduct from "../productAdd/medicineProduct.model.js";
import { calculateFinalPrice } from "../productAdd/medicineProduct.rules.js";
import PrescriptionUpload from "../prescriptionUpload/prescriptionUpload.model.js";
import { sendMedicineRequestEmail } from "./medicineRequest.email.js";
import MedicineRequest, {
  MEDICINE_REQUEST_UPDATE_STATUSES,
} from "./medicineRequest.model.js";

const createMedicineRequestWithCode = async (requestData) => {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await MedicineRequest.create({
        ...requestData,
        requestCode: `MED-${randomInt(1_000_000_000, 10_000_000_000)}`,
      });
    } catch (error) {
      const requestCodeCollision =
        error?.code === 11000 &&
        (error.keyPattern?.requestCode || error.keyValue?.requestCode);

      if (!requestCodeCollision || attempt === 2) {
        throw error;
      }
    }
  }

  throw new ApiError(500, "Medicine request could not be created");
};

export const createMedicineRequestService = async (payload, customer) => {
  const requestedProducts = payload.products || [];
  const productIds = requestedProducts.map(({ productId }) => productId);

  if (productIds.some((productId) => !mongoose.Types.ObjectId.isValid(productId))) {
    throw new ApiError(400, "Invalid product id");
  }

  const activeProducts = productIds.length
    ? await MedicineProduct.find({
        _id: { $in: productIds },
        activeStatus: true,
      }).select("name packSize mrp discountPercent imageUrl")
    : [];
  const productsById = new Map(
    activeProducts.map((product) => [product._id.toString(), product]),
  );

  const products = requestedProducts.map(({ productId, quantity }) => {
    const product = productsById.get(productId);
    if (!product) {
      throw new ApiError(404, `Active medicine product not found: ${productId}`);
    }

    return {
      productId: product._id,
      quantity,
      productSnapshot: {
        name: product.name,
        packSize: product.packSize,
        mrp: product.mrp,
        discountPercent: product.discountPercent,
        finalPrice: calculateFinalPrice(product.mrp, product.discountPercent),
        imageUrl: product.imageUrl || "",
      },
    };
  });

  let prescriptionUploads = [];
  if (payload.requestId) {
    const uploadMatches = [{ uploadBatchId: payload.requestId }];
    if (mongoose.Types.ObjectId.isValid(payload.requestId)) {
      uploadMatches.push({ _id: payload.requestId });
    }

    prescriptionUploads = await PrescriptionUpload.find({
      customerId: customer._id,
      $or: uploadMatches,
    }).select("_id s3Key contentType");

    if (!prescriptionUploads.length) {
      throw new ApiError(404, "Prescription upload request not found");
    }
  }

  const requestSource =
    products.length && prescriptionUploads.length
      ? "product_and_prescription"
      : products.length
        ? "product"
        : prescriptionUploads.length
          ? "prescription"
          : "general";

  const medicineRequest = await createMedicineRequestWithCode({
    customerId: customer._id,
    requestSource,
    products,
    prescriptionUploadRequestId: payload.requestId || null,
    prescriptionUploadIds: prescriptionUploads.map((upload) => upload._id),
    customerName: payload.customerName,
    email: payload.email,
    mobile: payload.mobile,
    mobileCountryCode: payload.mobileCountryCode || customer.mobileCountryCode || "+91",
    deliveryAddress: payload.address,
    customerNote: payload.customerNote || "",
    statusHistory: [
      {
        status: "pending",
        remarks: "Request submitted",
        actorId: customer._id,
        actorRole: "customer",
      },
    ],
  });

  const notificationUpdate = {
    emailNotificationStatus: "sent",
    emailNotificationError: "",
    emailNotifiedAt: new Date(),
  };
  try {
    await sendMedicineRequestEmail(medicineRequest, prescriptionUploads);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("MEDICINE REQUEST EMAIL: send failed", {
      requestId: medicineRequest.requestCode,
      message,
    });
    notificationUpdate.emailNotificationStatus = "failed";
    notificationUpdate.emailNotificationError = message.slice(0, 500);
    notificationUpdate.emailNotifiedAt = null;
  }
  await MedicineRequest.updateOne(
    { _id: medicineRequest._id },
    { $set: notificationUpdate },
  );

  return {
    requestId: medicineRequest.requestCode,
    status: medicineRequest.status,
    requestSource: medicineRequest.requestSource,
    products: medicineRequest.products,
    prescriptionUploadRequestId: medicineRequest.prescriptionUploadRequestId,
    createdAt: medicineRequest.createdAt,
  };
};

export const getMedicineRequestsService = async (query) =>
  queryBuilder({
    model: MedicineRequest,
    query,
    searchFields: ["requestCode", "customerName", "mobile"],
    filterFields: ["status", "requestSource"],
    sortFields: ["requestCode", "status", "createdAt", "updatedAt"],
    defaultSort: { createdAt: -1 },
  });

const findMedicineRequest = async (identifier) => {
  if (typeof identifier === "string" && /^\d{12}$/.test(identifier)) {
    return MedicineRequest.findOne({ requestCode: identifier });
  }

  const filter = mongoose.Types.ObjectId.isValid(identifier)
    ? { _id: identifier }
    : { requestCode: identifier };
  return MedicineRequest.findOne(filter);
};

export const getMedicineRequestByIdService = async (identifier) => {
  const request = await findMedicineRequest(identifier);
  if (!request) {
    throw new ApiError(404, "Medicine request not found");
  }

  const requestData = request.toObject();
  const requestProducts = requestData.products || [];
  const prescriptionUploadIds = requestData.prescriptionUploadIds || [];
  const productIds = requestProducts
    .map((item) => item.productId)
    .filter(Boolean);

  const [products, uploads] = await Promise.all([
    productIds.length
      ? MedicineProduct.find({ _id: { $in: productIds } })
          .select("imageUrl")
          .lean()
      : [],
    prescriptionUploadIds.length
      ? PrescriptionUpload.find({
          _id: { $in: prescriptionUploadIds },
          customerId: requestData.customerId,
        })
          .select("s3Key contentType sizeBytes")
          .lean()
      : [],
  ]);

  const productImages = new Map(
    products.map((product) => [product._id.toString(), product.imageUrl || ""]),
  );
  const prescriptionImages = await Promise.all(
    uploads.map(async (upload) => ({
      id: upload._id,
      contentType: upload.contentType,
      sizeBytes: upload.sizeBytes,
      url: await getSignedUrl(
        s3,
        new GetObjectCommand({
          Bucket: process.env.AWS_S3_BUCKET,
          Key: upload.s3Key,
          ResponseContentType: upload.contentType,
          ResponseContentDisposition: "inline",
          ResponseCacheControl: "private, no-store",
        }),
        { expiresIn: 300 },
      ),
      urlExpiresInSeconds: 300,
    })),
  );

  return {
    ...requestData,
    products: requestProducts.map((item) => ({
      ...item,
      productImageUrl:
        item.productSnapshot?.imageUrl ||
        productImages.get(item.productId.toString()) ||
        null,
    })),
    prescriptionImages,
  };
};

export const updateMedicineRequestStatusService = async (
  identifier,
  { status, remarks = "" },
  actor,
) => {
  if (!MEDICINE_REQUEST_UPDATE_STATUSES.includes(status)) {
    throw new ApiError(400, "Invalid medicine request status");
  }
  if (status === "cancelled" && (!remarks || remarks.trim().length < 5)) {
    throw new ApiError(
      400,
      "Please provide a valid reason for cancellation (at least 5 characters).",
    );
  }

  const request = await findMedicineRequest(identifier);
  if (!request) {
    throw new ApiError(404, "Medicine request not found");
  }

  if (request.status !== status) {
    request.status = status;
    request.updatedBy = actor.id;
    request.statusHistory.push({
      status,
      remarks,
      actorId: actor.id,
      actorRole: actor.type,
    });
    await request.save();
  }

  return request;
};
