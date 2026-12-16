import mongoose from "mongoose";

const prescriptionUploadSchema = new mongoose.Schema(
  {
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    uploadBatchId: {
      type: String,
      required: true,
      index: true,
    },
    s3Key: {
      type: String,
      required: true,
      unique: true,
    },
    contentType: {
      type: String,
      enum: ["image/jpeg", "image/png"],
      required: true,
    },
    sizeBytes: {
      type: Number,
      required: true,
      min: 1,
    },
  },
  { timestamps: true },
);

prescriptionUploadSchema.index({ customerId: 1, createdAt: -1 });

export default mongoose.model(
  "MedicinePrescriptionUpload",
  prescriptionUploadSchema,
);
