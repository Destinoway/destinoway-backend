import mongoose from "mongoose";

const busMarkupSchema = new mongoose.Schema({
  _id: String,
  flatMarkup: { type: Number, min: 0 },
  markupPercent: { type: Number, min: 0 },
}, { timestamps: true });

export const busMarkupSettingsId = "default";
export default mongoose.model("BusMarkupSettings", busMarkupSchema);
