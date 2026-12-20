import type { Request, Response, NextFunction } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { AppError } from "../../middlewares/error.middleware.js";
import { RecyclingCenter } from "./recycling-center.model.js";

const createCenterSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters"),
  address: z.string().trim().min(4, "Address must be at least 4 characters"),
  city: z.string().trim().min(2, "City must be at least 2 characters"),
  phone: z.string().trim().optional().default(""),
  isActive: z.boolean().default(true),
});

const updateCenterSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").optional(),
  address: z.string().trim().min(4, "Address must be at least 4 characters").optional(),
  city: z.string().trim().min(2, "City must be at least 2 characters").optional(),
  phone: z.string().trim().optional(),
  isActive: z.boolean().optional(),
});

function getParamId(req: Request): string {
  const id = req.params.id;
  if (typeof id !== "string" || !mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError("Invalid recycling center ID", 400);
  }
  return id;
}

export async function getActiveCenters(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const centers = await RecyclingCenter.find({ isActive: true }).sort({ city: 1, name: 1 });
    res.status(200).json({
      success: true,
      message: "Active recycling centers fetched",
      data: centers,
    });
  } catch (error) {
    next(error);
  }
}

export async function getAllCenters(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const centers = await RecyclingCenter.find().sort({ createdAt: -1 });
    res.status(200).json({
      success: true,
      message: "All recycling centers fetched",
      data: centers,
    });
  } catch (error) {
    next(error);
  }
}

export async function createCenter(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = createCenterSchema.parse(req.body);
    const center = await RecyclingCenter.create(parsed);

    res.status(201).json({
      success: true,
      message: "Recycling center created successfully",
      data: center,
    });
  } catch (error) {
    next(error);
  }
}

export async function updateCenter(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = getParamId(req);
    const parsed = updateCenterSchema.parse(req.body);

    const center = await RecyclingCenter.findByIdAndUpdate(id, parsed, {
      new: true,
      runValidators: true,
    });

    if (!center) {
      throw new AppError("Recycling center not found", 404);
    }

    res.status(200).json({
      success: true,
      message: "Recycling center updated successfully",
      data: center,
    });
  } catch (error) {
    next(error);
  }
}

export async function deleteCenter(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = getParamId(req);
    const center = await RecyclingCenter.findById(id);

    if (!center) {
      throw new AppError("Recycling center not found", 404);
    }

    const db = mongoose.connection.db;
    if (!db) {
      throw new AppError("Database connection not ready", 500);
    }

    const usedCount = await db
      .collection("collection_requests")
      .countDocuments({ "items.recycling.recyclingCenterId": new mongoose.Types.ObjectId(id) });

    if (usedCount > 0) {
      center.isActive = false;
      await center.save();

      res.status(200).json({
        success: true,
        message: "Recycling center is used in collection requests and was deactivated instead",
        data: center,
      });
      return;
    }

    await RecyclingCenter.findByIdAndDelete(id);

    res.status(200).json({
      success: true,
      message: "Recycling center deleted successfully",
      data: null,
    });
  } catch (error) {
    next(error);
  }
}
