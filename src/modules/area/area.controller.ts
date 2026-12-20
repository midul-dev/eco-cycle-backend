import type { Request, Response, NextFunction } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { AppError } from "../../middlewares/error.middleware.js";
import { ServiceArea } from "./area.model.js";

const createAreaSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters"),
  city: z.string().trim().min(2, "City must be at least 2 characters"),
  description: z.string().trim().optional().default(""),
  isActive: z.boolean().default(true),
});

const updateAreaSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").optional(),
  city: z.string().trim().min(2, "City must be at least 2 characters").optional(),
  description: z.string().trim().optional(),
  isActive: z.boolean().optional(),
});

function getParamId(req: Request): string {
  const id = req.params.id;
  if (typeof id !== "string" || !mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError("Invalid service area ID", 400);
  }
  return id;
}

export async function getActiveAreas(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const areas = await ServiceArea.find({ isActive: true }).sort({ city: 1, name: 1 });
    res.status(200).json({
      success: true,
      message: "Active service areas fetched",
      data: areas,
    });
  } catch (error) {
    next(error);
  }
}

export async function getAllAreas(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const areas = await ServiceArea.find().sort({ createdAt: -1 });
    res.status(200).json({
      success: true,
      message: "All service areas fetched",
      data: areas,
    });
  } catch (error) {
    next(error);
  }
}

export async function createArea(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = createAreaSchema.parse(req.body);
    const area = await ServiceArea.create(parsed);

    res.status(201).json({
      success: true,
      message: "Service area created successfully",
      data: area,
    });
  } catch (error) {
    next(error);
  }
}

export async function updateArea(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = getParamId(req);
    const parsed = updateAreaSchema.parse(req.body);

    const area = await ServiceArea.findByIdAndUpdate(id, parsed, {
      new: true,
      runValidators: true,
    });

    if (!area) {
      throw new AppError("Service area not found", 404);
    }

    res.status(200).json({
      success: true,
      message: "Service area updated successfully",
      data: area,
    });
  } catch (error) {
    next(error);
  }
}

export async function deleteArea(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = getParamId(req);
    const area = await ServiceArea.findById(id);

    if (!area) {
      throw new AppError("Service area not found", 404);
    }

    const db = mongoose.connection.db;
    if (!db) {
      throw new AppError("Database connection not ready", 500);
    }

    const usedCount = await db
      .collection("collection_requests")
      .countDocuments({ serviceAreaId: new mongoose.Types.ObjectId(id) });

    if (usedCount > 0) {
      area.isActive = false;
      await area.save();

      res.status(200).json({
        success: true,
        message: "Service area is used in collection requests and was deactivated instead",
        data: area,
      });
      return;
    }

    await ServiceArea.findByIdAndDelete(id);

    res.status(200).json({
      success: true,
      message: "Service area deleted successfully",
      data: null,
    });
  } catch (error) {
    next(error);
  }
}
