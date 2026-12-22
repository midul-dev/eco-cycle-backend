import type { Request, Response, NextFunction } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { AppError } from "../../middlewares/error.middleware.js";
import { WasteCategory } from "./category.model.js";

const createCategorySchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters"),
  description: z.string().trim().min(5, "Description must be at least 5 characters"),
  examples: z.array(z.string().trim().min(1)).default([]),
  image: z.url("A valid image URL is required"),
  pricePerKg: z.coerce.number().finite("Enter a valid price").min(0, "Price per kg must be 0 or greater"),
  isActive: z.boolean().default(true),
});

const updateCategorySchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").optional(),
  description: z.string().trim().min(5, "Description must be at least 5 characters").optional(),
  examples: z.array(z.string().trim().min(1)).optional(),
  image: z.url("A valid image URL is required").optional(),
  pricePerKg: z.coerce.number().finite("Enter a valid price").min(0, "Price per kg must be 0 or greater").optional(),
  isActive: z.boolean().optional(),
});

function getParamId(req: Request): string {
  const id = req.params.id;
  if (typeof id !== "string" || !mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError("Invalid category ID", 400);
  }
  return id;
}

export async function getActiveCategories(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const categories = await WasteCategory.find({ isActive: true }).sort({ name: 1 });
    res.status(200).json({
      success: true,
      message: "Active waste categories fetched",
      data: categories,
    });
  } catch (error) {
    next(error);
  }
}

export async function getAllCategories(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const categories = await WasteCategory.find().sort({ createdAt: -1 });
    res.status(200).json({
      success: true,
      message: "All waste categories fetched",
      data: categories,
    });
  } catch (error) {
    next(error);
  }
}

export async function createCategory(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = createCategorySchema.parse(req.body);
    const category = await WasteCategory.create(parsed);

    res.status(201).json({
      success: true,
      message: "Waste category created successfully",
      data: category,
    });
  } catch (error) {
    next(error);
  }
}

export async function updateCategory(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = getParamId(req);
    const parsed = updateCategorySchema.parse(req.body);

    const category = await WasteCategory.findByIdAndUpdate(id, parsed, {
      new: true,
      runValidators: true,
    });

    if (!category) {
      throw new AppError("Waste category not found", 404);
    }

    res.status(200).json({
      success: true,
      message: "Waste category updated successfully",
      data: category,
    });
  } catch (error) {
    next(error);
  }
}

export async function deleteCategory(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = getParamId(req);
    const category = await WasteCategory.findById(id);

    if (!category) {
      throw new AppError("Waste category not found", 404);
    }

    const db = mongoose.connection.db;
    if (!db) {
      throw new AppError("Database connection not ready", 500);
    }

    const usedCount = await db
      .collection("collection_requests")
      .countDocuments({ "items.categoryId": new mongoose.Types.ObjectId(id) });

    if (usedCount > 0) {
      category.isActive = false;
      await category.save();

      res.status(200).json({
        success: true,
        message: "Category is used in collection requests and was deactivated instead",
        data: category,
      });
      return;
    }

    await WasteCategory.findByIdAndDelete(id);

    res.status(200).json({
      success: true,
      message: "Waste category deleted successfully",
      data: null,
    });
  } catch (error) {
    next(error);
  }
}
