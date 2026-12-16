import { asyncHandler } from "../../../middleware/asyncHandler.js";
import { sendSuccess } from "../../../utils/response/ApiResponse.js";
import {
  createMedicineRequestService,
  getMedicineRequestByIdService,
  getMedicineRequestsService,
  updateMedicineRequestStatusService,
} from "./medicineRequest.service.js";

export const createMedicineRequest = asyncHandler(async (req, res) => {
  await createMedicineRequestService(req.body, req.user);
  res.status(201).json({
    success: true,
    message: "Medicine request received successfully. Our team will connect with you shortly.",
  });
});

export const getAdminMedicineRequests = asyncHandler(async (req, res) => {
  const result = await getMedicineRequestsService(req.query);
  const requests = result.data.map(({ customerId, requestSource, ...request }) => request);
  sendSuccess(
    res,
    "Medicine requests fetched successfully",
    requests,
    result.meta,
  );
});

export const getAdminMedicineRequest = asyncHandler(async (req, res) => {
  const request = await getMedicineRequestByIdService(req.params.requestId);
  sendSuccess(res, "Medicine request fetched successfully", request);
});

export const updateAdminMedicineRequestStatus = asyncHandler(async (req, res) => {
  const request = await updateMedicineRequestStatusService(
    req.params.requestId,
    req.body,
    req.user,
  );
  sendSuccess(res, "Medicine request status updated successfully", request);
});
