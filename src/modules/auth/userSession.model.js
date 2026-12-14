import mongoose from "mongoose";

const userSessionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  sessionId: { type: String, required: true, unique: true },
  tokenFamilyId: { type: String, required: true, unique: true },
  refreshTokenHash: { type: String, required: true },
  refreshTokenJti: { type: String, required: true, unique: true },
  rotatedTokenJtis: { type: [String], default: [] },
  status: { type: String, enum: ["active", "revoked", "expired", "compromised"], default: "active", index: true },
  clientType: { type: String, enum: ["customer_app", "captain_app", "admin_dashboard", "staff_dashboard", "other"], required: true },
  createdAt: { type: Date, default: Date.now, required: true },
  lastUsedAt: { type: Date, default: Date.now, required: true },
  expiresAt: { type: Date, required: true, index: true },
  absoluteExpiresAt: { type: Date, required: true, index: true },
  lastRotationAt: { type: Date, default: null },
  revokedAt: { type: Date, default: null },
  revokeReason: { type: String, default: null },
  replacedByJti: { type: String, default: null },
  userAgent: { type: String, default: null, maxlength: 256 },
}, { timestamps: false });

userSessionSchema.index({ userId: 1, status: 1, expiresAt: 1 });
userSessionSchema.index({ expiresAt: 1, status: 1 });

export default mongoose.model("UserSession", userSessionSchema);
