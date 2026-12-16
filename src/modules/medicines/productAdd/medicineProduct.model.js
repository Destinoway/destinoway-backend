import mongoose from "mongoose";

const medicineProductSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    slug: {
      type: String,
      trim: true,
      lowercase: true,
      unique: true,
      sparse: true,
    },
    description: {
      type: String,
      trim: true,
      default: "",
    },
    packSize: {
      type: String,
      required: true,
      trim: true,
    },
    imageUrl: {
      type: String,
      trim: true,
      default: "",
    },
    mrp: {
      type: Number,
      min: 0,
      default: null,
    },
    indicativePrice: {
      type: Number,
      min: 0,
      default: null,
    },
    discountPercent: {
      type: Number,
      min: 0,
      max: 100,
      default: 0,
    },
    availability: {
      type: String,
      enum: ["in_stock", "limited", "out_of_stock"],
      default: "in_stock",
    },
    activeStatus: {
      type: Boolean,
      default: true,
    },
    status: {
      type: String,
      enum: ["pending", "cancel", "delevird"],
      default: "pending",
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true },
);

medicineProductSchema.index({ name: 1 });
medicineProductSchema.index({ status: 1, activeStatus: 1 });

export default mongoose.model("MedicineProduct", medicineProductSchema);
