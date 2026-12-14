import mongoose from "mongoose";

const schema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
  tagline: { type: String, trim: true, maxlength: 150, default: "" },
  imageUrl: { type: String, required: true, maxlength: 2048 },
  // Supplier destination id (from POST /api/v1/destination/search) used to start a hotel search
  locationId: { type: String, required: true, trim: true, maxlength: 100 },
  stateName: { type: String, trim: true, maxlength: 100, default: null },
  countryCode: { type: String, trim: true, uppercase: true, minlength: 2, maxlength: 2, default: "IN" },
  sortOrder: { type: Number, default: 0, min: 0 },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

schema.index({ locationId: 1 }, { unique: true });
schema.index({ isActive: 1, sortOrder: 1, _id: 1 });

export default mongoose.model("PopularHotelDestination", schema);
