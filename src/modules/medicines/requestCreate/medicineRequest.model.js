import mongoose from "mongoose";

export const MEDICINE_REQUEST_STATUSES = [
  "pending",
  "under_review",
  "customer_contacted",
  "quoted",
  "awaiting_customer",
  "confirmed",
  "preparing",
  "dispatched",
  "delivered",
  "cancelled",
];

export const MEDICINE_REQUEST_UPDATE_STATUSES = [
  "pending",
  "delivered",
  "cancelled",
];

const deliveryAddressSchema = new mongoose.Schema(
  {
    flatHouse: {
      type: String,
      required: true,
      trim: true,
    },
    streetArea: {
      type: String,
      required: true,
      trim: true,
    },
    landmark: {
      type: String,
      trim: true,
      default: "",
    },
    city: {
      type: String,
      required: true,
      trim: true,
    },
    state: {
      type: String,
      required: true,
      trim: true,
    },
    pinCode: {
      type: String,
      required: true,
      trim: true,
    },
    deliveryNote: {
      type: String,
      trim: true,
      default: "",
    },
  },
  { _id: false },
);

const statusHistorySchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: MEDICINE_REQUEST_STATUSES,
      required: true,
    },
    remarks: {
      type: String,
      trim: true,
      default: "",
    },
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    actorRole: {
      type: String,
      enum: ["customer", "staff", "admin"],
      required: true,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false },
);

const medicineRequestProductSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "MedicineProduct",
      required: true,
    },
    quantity: {
      type: Number,
      required: true,
      min: 1,
    },
    productSnapshot: {
      name: { type: String, required: true },
      packSize: { type: String, default: "" },
      mrp: { type: Number, default: null },
      discountPercent: { type: Number, default: null },
      finalPrice: { type: Number, default: null },
      imageUrl: { type: String, default: "" },
    },
  },
  { _id: false },
);

const medicineRequestSchema = new mongoose.Schema(
  {
    requestCode: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    requestSource: {
      type: String,
      enum: ["product", "prescription", "product_and_prescription", "general"],
      required: true,
    },
    products: {
      type: [medicineRequestProductSchema],
      default: [],
    },
    prescriptionUploadRequestId: {
      type: String,
      default: null,
    },
    prescriptionUploadIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "MedicinePrescriptionUpload",
      },
    ],
    customerName: {
      type: String,
      required: true,
      trim: true,
    },
    mobile: {
      type: String,
      required: true,
      trim: true,
    },
    mobileCountryCode: {
      type: String,
      required: true,
      trim: true,
      default: "+91",
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 254,
      match: /^\S+@\S+\.\S+$/,
    },
    deliveryAddress: {
      type: deliveryAddressSchema,
      required: true,
    },
    customerNote: {
      type: String,
      trim: true,
      default: "",
    },
    status: {
      type: String,
      enum: MEDICINE_REQUEST_STATUSES,
      default: "pending",
    },
    statusHistory: {
      type: [statusHistorySchema],
      default: [],
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    emailNotificationStatus: {
      type: String,
      enum: ["pending", "sent", "failed"],
      default: "pending",
    },
    emailNotificationError: {
      type: String,
      default: "",
    },
    emailNotifiedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true },
);

medicineRequestSchema.index({ customerId: 1, createdAt: -1 });

export default mongoose.model("MedicineRequest", medicineRequestSchema);
