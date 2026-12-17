import mongoose from "mongoose";
import ApiError from "../../../utils/response/ApiError.js";
import MedicineProduct from "./medicineProduct.model.js";
import { queryBuilder } from "../../../utils/queryBuilder.js";
import { calculateFinalPrice } from "./medicineProduct.rules.js";
import { medicineProductQueryValidation } from "./medicineProduct.validation.js";

const validateProductId = (id) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ApiError(400, "Invalid medicine product id");
  }
};

// Return the same fields for Mongoose documents and lean results, including legacy products.
const productResponse = (product) => ({
  _id: product._id,
  name: product.name,
  slug: product.slug,
  description: product.description,
  packSize: product.packSize,
  imageUrl: product.imageUrl,
  mrp: product.mrp ?? null,
  discountPercent: product.discountPercent ?? 0,
  finalPrice: calculateFinalPrice(product.mrp, product.discountPercent),
  availability:
    product.availability === "limited" ? "in_stock" : product.availability,
  activeStatus: product.activeStatus,
  updatedBy: product.updatedBy,
  createdAt: product.createdAt,
  updatedAt: product.updatedAt,
});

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

  const product = await MedicineProduct.create({
    ...payload,
    slug,
    updatedBy: userId,
  });
  return productResponse(product);
};

export const getMedicineProductsService = async (
  query = {},
  publicOnly = false,
) => {
  const { value, error } = medicineProductQueryValidation.validate(query);
  if (error) throw new ApiError(400, error.message);

  const filters = { ...value };
  if (publicOnly) filters.activeStatus = true;
  if (value.search) filters.search = RegExp.escape(value.search);
  // Existing products with limited stock are still available.
  if (value.availability === "in_stock") {
    filters.availability = { $in: ["in_stock", "limited"] };
  }

  const { data, meta } = await queryBuilder({
    model: MedicineProduct,
    query: filters,
    searchFields: ["name", "packSize", "description"],
    filterFields: ["availability", "activeStatus"],
    sortFields: [
      "name",
      "mrp",
      "discountPercent",
      "activeStatus",
      "createdAt",
      "updatedAt",
    ],
    defaultSort: { createdAt: -1, _id: -1 },
  });
  return { data: data.map(productResponse), meta };
};

export const getMedicineProductByIdService = async (id, publicOnly = false) => {
  validateProductId(id);
  const filter = { _id: id };
  if (publicOnly) {
    filter.activeStatus = true;
  }

  const product = await MedicineProduct.findOne(filter).lean();
  if (!product) {
    throw new ApiError(404, "Medicine product not found");
  }

  return productResponse(product);
};

export const updateMedicineProductService = async (id, payload, userId) => {
  validateProductId(id);

  if (payload.slug) {
    payload.slug = toSlug(payload.slug);
    if (!payload.slug) {
      throw new ApiError(400, "A valid product slug could not be generated");
    }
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
      returnDocument: "after",
      runValidators: true,
    },
  );

  if (!product) {
    throw new ApiError(404, "Medicine product not found");
  }

  return productResponse(product);
};

export const deleteMedicineProductService = async (id) => {
  validateProductId(id);
  const product = await MedicineProduct.findByIdAndDelete(id);
  if (!product) {
    throw new ApiError(404, "Medicine product not found");
  }
  return { _id: product._id };
};
