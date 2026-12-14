import mongoose from "mongoose";

const schema = new mongoose.Schema({
  from: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
  to: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
  imageUrl: { type: String, required: true, maxlength: 2048 },
  sortOrder: { type: Number, default: 0, min: 0 },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

schema.index({ from: 1, to: 1 }, { unique: true, collation: { locale: "en", strength: 2 } });
schema.index({ isActive: 1, sortOrder: 1, _id: 1 });

export default mongoose.model("PopularBusRoute", schema);
