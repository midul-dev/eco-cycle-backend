import type { Request, Response, NextFunction } from "express";
import type { UploadApiResponse } from "cloudinary";
import cloudinary from "../../config/cloudinary.js";
import { AppError } from "../../middlewares/error.middleware.js";

function uploadBufferToCloudinary(buffer: Buffer): Promise<UploadApiResponse> {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: "eco-cycle",
        resource_type: "image",
      },
      (error, result) => {
        if (error || !result) {
          reject(error ?? new Error("Cloudinary upload failed"));
          return;
        }
        resolve(result);
      },
    );

    stream.end(buffer);
  });
}

export async function uploadImage(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.file) {
      throw new AppError("Image file is required (field name: image)", 400);
    }

    const result = await uploadBufferToCloudinary(req.file.buffer);

    res.status(200).json({
      success: true,
      message: "Image uploaded successfully",
      data: { url: result.secure_url },
    });
  } catch (error) {
    next(error);
  }
}
