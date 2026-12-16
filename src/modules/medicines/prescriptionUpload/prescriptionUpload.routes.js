import express from "express";
import multer from "multer";
import { protectCustomer } from "../../../middleware/customerAuth.middleware.js";
import ApiError from "../../../utils/response/ApiError.js";
import { uploadPrescriptions } from "./prescriptionUpload.controller.js";

const router = express.Router();
const maxFileSize = 5 * 1024 * 1024;
const maxFiles = 5;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: maxFileSize,
    files: maxFiles,
  },
  fileFilter: (req, file, callback) => {
    if (!["image/jpeg", "image/png"].includes(file.mimetype)) {
      return callback(
        new ApiError(400, "Only JPEG and PNG prescription images are supported"),
      );
    }

    callback(null, true);
  },
});

const parsePrescriptionFiles = (req, res, next) => {
  upload.array("files", maxFiles)(req, res, (error) => {
    if (error instanceof multer.MulterError) {
      if (error.code === "LIMIT_FILE_SIZE") {
        return next(new ApiError(400, "Each prescription image must be 5 MB or smaller"));
      }

      if (error.code === "LIMIT_FILE_COUNT") {
        return next(new ApiError(400, `Upload no more than ${maxFiles} images at a time`));
      }

      return next(new ApiError(400, error.message));
    }

    next(error);
  });
};

router.post(
  "/medicines/prescriptions/uploads",
  protectCustomer,
  parsePrescriptionFiles,
  uploadPrescriptions,
);

export default router;
