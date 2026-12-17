import { asyncHandler } from "../../../middleware/asyncHandler.js";
import { sendSuccess } from "../../../utils/response/ApiResponse.js";
import {
  createMedicineRequestService,
  getMedicineRequestByIdService,
  getMedicineRequestsService,
  updateMedicineRequestStatusService,
} from "./medicineRequest.service.js";

// Keep pre-existing order snapshots intact in storage, but omit retired fields.
function requestResponse(request) {
  const data = request.toObject ? request.toObject() : request;
  for (const { productSnapshot } of data.products ?? []) {
    if (productSnapshot) delete productSnapshot.indicativePrice;
  }
  return data;
}

export const createMedicineRequest = asyncHandler(async (req, res) => {
  await createMedicineRequestService(req.body, req.user);
  res.status(201).json({
    success: true,
    message: "Medicine request received successfully. Our team will connect with you shortly.",
  });
});

export const getAdminMedicineRequests = asyncHandler(async (req, res) => {
  const result = await getMedicineRequestsService(req.query);
  const requests = result.data.map(({ customerId, requestSource, ...request }) =>
    requestResponse(request),
  );
  sendSuccess(
    res,
    "Medicine requests fetched successfully",
    requests,
    result.meta,
  );
});

export const getAdminMedicineRequest = asyncHandler(async (req, res) => {
  const request = await getMedicineRequestByIdService(req.params.requestId);
  sendSuccess(
    res,
    "Medicine request fetched successfully",
    requestResponse(request),
  );
});

export const updateAdminMedicineRequestStatus = asyncHandler(async (req, res) => {
  const request = await updateMedicineRequestStatusService(
    req.params.requestId,
    req.body,
    req.user,
  );
  sendSuccess(
    res,
    "Medicine request status updated successfully",
    requestResponse(request),
  );
});
