import mongoose from "mongoose";

const userSessionAuditSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  sessionId: { type: String, required: true },
  tokenFamilyId: { type: String, required: true },
  tokenJti: { type: String, required: true },
  eventType: { type: String, enum: ["refresh_token_reuse"], required: true },
  occurredAt: { type: Date, default: Date.now, required: true },
}, { timestamps: false });

userSessionAuditSchema.index({ sessionId: 1, tokenJti: 1, eventType: 1 }, { unique: true });
userSessionAuditSchema.index({ userId: 1, occurredAt: -1 });

const immutableOperations = ["updateOne", "updateMany", "findOneAndUpdate", "deleteOne", "deleteMany", "findOneAndDelete", "replaceOne"];
userSessionAuditSchema.pre("save", function () {
  if (!this.isNew) throw new Error("Session audit records are append-only");
});
userSessionAuditSchema.pre(immutableOperations, function () {
  throw new Error("Session audit records are append-only");
});

export default mongoose.model("UserSessionAudit", userSessionAuditSchema);
