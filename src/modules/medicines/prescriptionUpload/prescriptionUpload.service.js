import sharp from "sharp";
import { DeleteObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";
import { s3 } from "../../../config/s3.config.js";
import ApiError from "../../../utils/response/ApiError.js";
import PrescriptionUpload from "./prescriptionUpload.model.js";

const getImageType = (buffer) => {
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return { contentType: "image/jpeg", extension: "jpg" };
  }

  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    )
  ) {
    return { contentType: "image/png", extension: "png" };
  }

  throw new ApiError(400, "Only valid JPEG and PNG prescription images are supported");
};

export const uploadPrescriptionsService = async (files, customerId) => {
  if (!files?.length) {
    throw new ApiError(400, "At least one prescription image is required");
  }

  const fileTypes = files.map((file) => {
    if (!file?.buffer?.length) {
      throw new ApiError(400, "An uploaded prescription image is empty");
    }

    return getImageType(file.buffer);
  });

  for (const {buffer} of files){
    try {
      await sharp(buffer,{limitInputPixels:32000000, failOn:"warning"}).resize(32,32).toBuffer();
    } catch {
      throw new ApiError(400,"A photo is damaged or too large to open. Choose a clear JPEG or PNG.");
    }
  }
  const requestId = randomUUID();
  const uploadedKeys = [];

  try {
    const records = [];

    for (let index = 0; index < files.length; index += 1) {
      const file = files[index];
      const fileType = fileTypes[index];
      const key = `medicines/prescriptions/${customerId}/${randomUUID()}.${fileType.extension}`;

      await s3.send(
        new PutObjectCommand({
          Bucket: process.env.AWS_S3_BUCKET,
          Key: key,
          Body: file.buffer,
          ContentType: fileType.contentType,
          ServerSideEncryption: "AES256",
          CacheControl: "private, no-store",
        }),
      );

      uploadedKeys.push(key);
      records.push({
        customerId,
        uploadBatchId: requestId,
        s3Key: key,
        contentType: fileType.contentType,
        sizeBytes: file.size,
      });
    }

    const savedUploads = await PrescriptionUpload.insertMany(records);

    return {
      requestId,
      uploads: savedUploads.map((upload) => ({
        id: upload._id,
        contentType: upload.contentType,
        sizeBytes: upload.sizeBytes,
      })),
    };
  } catch (error) {
    const cleanupResults = await Promise.allSettled(
      uploadedKeys.map((key) =>
        s3.send(
          new DeleteObjectCommand({
            Bucket: process.env.AWS_S3_BUCKET,
            Key: key,
          }),
        ),
      ),
    );

    cleanupResults.forEach((result) => {
      if (result.status === "rejected") {
        console.error("Prescription upload cleanup failed");
      }
    });

    throw error;
  }
};
