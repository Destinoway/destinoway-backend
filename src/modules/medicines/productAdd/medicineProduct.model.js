import mongoose from "mongoose";
import { isValidPackSize, stockOptions } from "./medicineProduct.rules.js";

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
      maxlength: 200,
      validate: { validator: isValidPackSize, message: "Invalid pack size" },
    },
    imageUrl: {
      type: String,
      trim: true,
      default: "",
    },
    mrp: {
      type: Number,
      min: 0,
      required: true,
    },
    discountPercent: {
      type: Number,
      min: 0,
      max: 100,
      default: 0,
    },
    availability: {
      type: String,
      enum: stockOptions,
      default: "in_stock",
    },
    activeStatus: {
      type: Boolean,
      default: true,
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
medicineProductSchema.index({ activeStatus: 1, availability: 1, createdAt: -1 });

export default mongoose.model("MedicineProduct", medicineProductSchema);
