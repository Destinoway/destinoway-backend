import mongoose from "mongoose";

const schema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    actorType: {
      type: String,
      enum: ["captain"],
      required: true,
      default: "captain",
    },
    action: {
      type: String,
      enum: ["registered"],
      required: true,
      default: "registered",
    },
    source: {
      type: String,
      enum: ["cab-backend"],
      required: true,
      default: "cab-backend",
    },
    applicationReference: {
      type: String,
      required: true,
      trim: true,
    },
    operationKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    identityCreated: {
      type: Boolean,
      required: true,
    },
    existingIdentity: {
      type: Boolean,
      required: true,
    },
    requestFingerprint: {
      type: String,
      required: true,
      trim: true,
    },
    mobileHash: {
      type: String,
      required: true,
      trim: true,
    },
    mobileCountryCode: {
      type: String,
      required: true,
      trim: true,
    },
    emailHash: {
      type: String,
      default: null,
      trim: true,
    },
    timestamp: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  { versionKey: false },
);

schema.index(
  { source: 1, applicationReference: 1 },
  { unique: true },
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

schema.pre("save", function () {
  if (!this.isNew) {
    throw new Error("Captain identity registration audit records are append-only");
  }
});

schema.pre(immutableOperations, function () {
  throw new Error("Captain identity registration audit records are append-only");
});

schema.pre(
  "deleteOne",
  { document: true, query: false },
  function () {
    throw new Error("Captain identity registration audit records are append-only");
  },
);

export default mongoose.model(
  "CaptainIdentityRegistrationAudit",
  schema,
);
