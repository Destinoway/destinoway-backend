import { asyncHandler } from "../../../middleware/asyncHandler.js";
import { sendSuccess } from "../../../utils/response/ApiResponse.js";
import { uploadPrescriptionsService } from "./prescriptionUpload.service.js";

export const uploadPrescriptions = asyncHandler(async (req, res) => {
  const result = await uploadPrescriptionsService(req.files, req.user._id);
  sendSuccess(res, "Prescription images uploaded successfully", result, null, 201);
});
