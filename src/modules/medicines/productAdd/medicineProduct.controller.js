import { asyncHandler } from "../../../middleware/asyncHandler.js";
import { sendSuccess } from "../../../utils/response/ApiResponse.js";
import {
  createMedicineProductService,
  deleteMedicineProductService,
  getMedicineProductByIdService,
  getMedicineProductsService,
  updateMedicineProductService,
} from "./medicineProduct.service.js";

export const createMedicineProduct = asyncHandler(async (req, res) => {
  const product = await createMedicineProductService(req.body, req.user.id);
  sendSuccess(res, "Medicine product created successfully", product, null, 201);
});

export const getPublicMedicineProducts = asyncHandler(async (req, res) => {
  const result = await getMedicineProductsService(req.query, true);
  sendSuccess(
    res,
    "Medicine products fetched successfully",
    result.data,
    result.meta,
  );
});

export const getAdminMedicineProducts = asyncHandler(async (req, res) => {
  const result = await getMedicineProductsService(req.query, false);
  sendSuccess(
    res,
    "Medicine products fetched successfully",
    result.data,
    result.meta,
  );
});

export const getPublicMedicineProductById = asyncHandler(async (req, res) => {
  const product = await getMedicineProductByIdService(req.params.id, true);
  sendSuccess(res, "Medicine product fetched successfully", product);
});

export const getAdminMedicineProductById = asyncHandler(async (req, res) => {
  const product = await getMedicineProductByIdService(req.params.id, false);
  sendSuccess(res, "Medicine product fetched successfully", product);
});

export const updateMedicineProduct = asyncHandler(async (req, res) => {
  const product = await updateMedicineProductService(
    req.params.id,
    req.body,
    req.user.id,
  );
  sendSuccess(res, "Medicine product updated successfully", product);
});

export const updateMedicineProductStatus = asyncHandler(async (req, res) => {
  const product = await updateMedicineProductService(
    req.params.id,
    { activeStatus: req.body.activeStatus },
    req.user.id,
  );
  sendSuccess(res, "Medicine product status updated successfully", product);
});

export const deleteMedicineProduct = asyncHandler(async (req, res) => {
  const product = await deleteMedicineProductService(req.params.id);
  sendSuccess(res, "Medicine product deleted successfully", {
    id: product._id,
  });
});
