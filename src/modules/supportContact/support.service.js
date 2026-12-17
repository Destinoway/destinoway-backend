import ApiError from "../../utils/response/ApiError.js";
import Support from "./support.model.js";
import { normalizeSupportPhones } from "./support.phones.js";

// CREATE
export const createSupportService = async (payload) => {
  const existingSupport = await Support.findOne({
    supportType: payload.supportType,
  });
  payload = normalizeSupportPhones(payload, existingSupport || {});

  // If already exists → update
  if (existingSupport) {
    const updatedSupport = await Support.findByIdAndUpdate(
      existingSupport._id,
      payload,
      {
        new: true,
        runValidators: true,
      }
    );

    return {
      message: "Support already exists, updated successfully",
      data: updatedSupport,
    };
  }

  // Else create new
  const support = await Support.create(payload);

  return {
    message: "Support created successfully",
    data: support,
  };
};

export const updateSupportService = async (id, payload) => {
  const existing = await Support.findById(id);
  if (!existing) throw new ApiError(404, "Support not found");
  payload = normalizeSupportPhones(payload, existing);
  const support = await Support.findByIdAndUpdate(
    id,
    payload,
    {
      new: true,
      runValidators: true,
    }
  );

  if (!support) {
    throw new ApiError(404, "Support not found");
  }

  return support;
};

// GET ALL
export const getAllSupportService = async () => {
  return await Support.find().sort({ createdAt: -1 });
};

export const getSingleSupportService = async (supportType) => {
  const support = await Support.findOne({
    supportType: supportType,
  });

  if (!support) {
    throw new ApiError(404, "Support not found");
  }

  return support;
};

// DELETE
export const deleteSupportService = async (id) => {
  const support = await Support.findByIdAndDelete(id);

  if (!support) {
    throw new ApiError(404, "Support not found");
  }

  return true;
};
