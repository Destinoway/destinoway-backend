import mongoose from "mongoose";

const userActorAssignmentSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    actorType: {
      type: String,
      enum: ["customer", "captain"],
      required: true,
    },
    status: {
      type: String,
      enum: ["active", "revoked"],
      required: true,
      default: "active",
    },
    grantSource: {
      type: String,
      required: true,
      trim: true,
    },
    grantReference: {
      type: String,
      default: null,
      trim: true,
    },
    grantedAt: {
      type: Date,
      required: true,
    },
    grantedBy: {
      type: String,
      default: null,
      trim: true,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    revokedBy: {
      type: String,
      default: null,
      trim: true,
    },
    revokeReference: {
      type: String,
      default: null,
      trim: true,
    },
  },
  { timestamps: true },
);

userActorAssignmentSchema.index(
  { userId: 1, actorType: 1 },
  { unique: true },
);
userActorAssignmentSchema.index({ userId: 1, status: 1, actorType: 1 });

export default mongoose.model("UserActorAssignment", userActorAssignmentSchema);
