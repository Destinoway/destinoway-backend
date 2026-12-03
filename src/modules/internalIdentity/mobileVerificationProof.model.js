import mongoose from "mongoose";

const schema = new mongoose.Schema(
  {
    proofHash: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    mobileHash: {
      type: String,
      required: true,
    },
    mobileCountryCode: {
      type: String,
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: true,
    },
    consumedAt: {
      type: Date,
      default: null,
    },
    consumedByOperationKey: {
      type: String,
      default: null,
      trim: true,
    },
  },
  { timestamps: true },
);

export default mongoose.model(
  "MobileVerificationProof",
  schema,
);
