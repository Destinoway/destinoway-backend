import { PutObjectCommand } from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";

import { s3 } from "../../config/s3.config.js";
import ApiError from "../../utils/response/ApiError.js";

export const uploadToS3 = async (file, folder = "cms") => {
  if (!file?.buffer?.length) {
    throw new ApiError(400, "File is required");
  }

  const fileKey = `${folder || "cms"}/${randomUUID()}-${file.originalname}`;
  const { buffer } = file;
  const isWebP =
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP";

  const command = new PutObjectCommand({
    Bucket: process.env.AWS_S3_BUCKET,
    Key: fileKey,
    Body: buffer,
    ContentType: isWebP ? "image/webp" : file.mimetype,
  });

  await s3.send(command);

  const urlPath = fileKey.split("/").map(encodeURIComponent).join("/");
  const url = `https://${process.env.AWS_CLOUDFRONT_DOMAIN}/${urlPath}`;

  return {
    url,
    key: fileKey,
  };
};
