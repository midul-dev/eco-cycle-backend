import type { ErrorRequestHandler } from "express";
import mongoose from "mongoose";
import multer from "multer";
import { ZodError } from "zod";

export class AppError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 500) {
    super(message);
    this.statusCode = statusCode;
    this.name = "AppError";
  }
}

function isDuplicateKeyError(err: unknown): err is { code: number; keyPattern?: Record<string, unknown> } {
  return typeof err === "object" && err !== null && "code" in err && (err as { code: unknown }).code === 11000;
}

export const errorMiddleware: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      message: err.message,
      data: null,
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      message: "Validation error",
      data: err.flatten().fieldErrors,
    });
    return;
  }

  if (err instanceof multer.MulterError) {
    const message =
      err.code === "LIMIT_FILE_SIZE" ? "File size must not exceed 5MB" : err.message;
    res.status(400).json({
      success: false,
      message,
      data: null,
    });
    return;
  }

  if (err instanceof mongoose.Error.ValidationError) {
    const fieldErrors: Record<string, string> = {};
    for (const [field, detail] of Object.entries(err.errors)) {
      fieldErrors[field] = detail.message;
    }
    res.status(400).json({
      success: false,
      message: "Validation error",
      data: fieldErrors,
    });
    return;
  }

  if (err instanceof mongoose.Error.CastError) {
    res.status(400).json({
      success: false,
      message: "Invalid resource ID",
      data: null,
    });
    return;
  }

  if (isDuplicateKeyError(err)) {
    const field = err.keyPattern ? Object.keys(err.keyPattern)[0] : "record";
    res.status(409).json({
      success: false,
      message: `A record with this ${field} already exists`,
      data: null,
    });
    return;
  }

  const isProduction = process.env.NODE_ENV === "production";
  const message =
    !isProduction && err instanceof Error ? err.message : "Internal server error";
  console.error("Unhandled error:", err);

  res.status(500).json({
    success: false,
    message,
    data: null,
  });
};
