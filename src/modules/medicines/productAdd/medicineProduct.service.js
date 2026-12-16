import mongoose from "mongoose";
import ApiError from "../../../utils/response/ApiError.js";
import MedicineProduct from "./medicineProduct.model.js";
import { queryBuilder } from "../../../utils/queryBuilder.js";

const toSlug = (value) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export const createMedicineProductService = async (payload, userId) => {
  const slug = payload.slug ? toSlug(payload.slug) : toSlug(payload.name);

  if (!slug) {
    throw new ApiError(400, "A valid product slug could not be generated");
  }

  const existingSlug = await MedicineProduct.findOne({ slug });
  if (existingSlug) {
    throw new ApiError(400, "A product with this name or slug already exists");
  }

  return MedicineProduct.create({
    ...payload,
    slug,
    updatedBy: userId,
  });
};

export const getMedicineProductsService = async (query, publicOnly = false) => {
  const effectiveQuery = publicOnly
    ? { ...query, activeStatus: "true" }
    : query;

  return queryBuilder({
    model: MedicineProduct,
    query: effectiveQuery,
    searchFields: ["name", "packSize", "description"],
    filterFields: ["availability", "activeStatus", "status"],
    sortFields: ["name", "mrp", "indicativePrice", "status", "createdAt", "updatedAt"],
    defaultSort: { createdAt: -1 },
  });
};

export const getMedicineProductByIdService = async (id, publicOnly = false) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ApiError(400, "Invalid medicine product id");
  }

  const filter = { _id: id };
  if (publicOnly) {
    filter.activeStatus = true;
  }

  const product = await MedicineProduct.findOne(filter).lean();
  if (!product) {
    throw new ApiError(404, "Medicine product not found");
  }

  return product;
};

export const updateMedicineProductService = async (id, payload, userId) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ApiError(400, "Invalid medicine product id");
  }

  if (payload.slug) {
    payload.slug = toSlug(payload.slug);
  }

  if (payload.slug) {
    const existingSlug = await MedicineProduct.findOne({
      slug: payload.slug,
      _id: { $ne: id },
    });

    if (existingSlug) {
      throw new ApiError(400, "A product with this name or slug already exists");
    }
  }

  const product = await MedicineProduct.findByIdAndUpdate(
    id,
    {
      ...payload,
      updatedBy: userId,
    },
    {
      new: true,
      runValidators: true,
    },
  );

  if (!product) {
    throw new ApiError(404, "Medicine product not found");
  }

  return product;
};
