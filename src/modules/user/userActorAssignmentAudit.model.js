import mongoose from "mongoose";

const userActorAssignmentAuditSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    actorType: {
      type: String,
      enum: ["customer", "captain"],
      required: true,
    },
    action: {
      type: String,
      enum: ["granted", "revoked"],
      required: true,
    },
    source: {
      type: String,
      required: true,
      trim: true,
    },
    reference: {
      type: String,
      default: null,
      trim: true,
    },
    operationKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    performedBy: {
      type: String,
      required: true,
      trim: true,
    },
    timestamp: {
      type: Date,
      required: true,
      default: Date.now,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: undefined,
    },
  },
  { versionKey: false },
);

userActorAssignmentAuditSchema.index({ userId: 1, timestamp: -1 });
userActorAssignmentAuditSchema.index(
  { source: 1, actorType: 1, action: 1, reference: 1 },
  {
    unique: true,
    partialFilterExpression: { reference: { $type: "string" } },
  },
);

const immutableOperations = [
  "updateOne",
  "updateMany",
  "findOneAndUpdate",
  "replaceOne",
  "deleteOne",
  "deleteMany",
  "findOneAndDelete",
];

userActorAssignmentAuditSchema.pre("save", function () {
  if (!this.isNew) {
    throw new Error("Actor assignment audit records are append-only");
  }
});

userActorAssignmentAuditSchema.pre(immutableOperations, function () {
  throw new Error("Actor assignment audit records are append-only");
});

userActorAssignmentAuditSchema.pre(
  "deleteOne",
  { document: true, query: false },
  function () {
    throw new Error("Actor assignment audit records are append-only");
  },
);

export default mongoose.model(
  "UserActorAssignmentAudit",
  userActorAssignmentAuditSchema,
);
