import type { Request, Response, NextFunction } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { AppError } from "../../middlewares/error.middleware.js";

interface BetterAuthUserDoc {
  _id: mongoose.Types.ObjectId | string;
  id?: string;
  name: string;
  email: string;
  phone?: string | null;
  image?: string | null;
  role: string;
  isActive?: boolean;
}

const updateProfileSchema = z.object({
  name: z.string().trim().min(2, "Full name must be at least 2 characters").optional(),
  phone: z
    .string()
    .trim()
    .refine((val) => val === "" || val.length >= 7, "Enter a valid phone number")
    .optional(),
  image: z
    .union([z.url("Enter a valid image URL"), z.literal("")])
    .optional(),
});

function getDb() {
  const db = mongoose.connection.db;
  if (!db) {
    throw new AppError("Database connection not ready", 500);
  }
  return db;
}

function buildUserIdFilter(userId: string): Record<string, unknown> {
  if (mongoose.Types.ObjectId.isValid(userId)) {
    return {
      $or: [{ _id: new mongoose.Types.ObjectId(userId) }, { id: userId }],
    };
  }
  return { id: userId };
}

function mapProfile(doc: BetterAuthUserDoc) {
  return {
    name: doc.name,
    email: doc.email,
    phone: doc.phone ?? "",
    image: doc.image ?? "",
    role: doc.role,
  };
}

export async function getProfile(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401);
    }

    const db = getDb();
    const user = await db
      .collection<BetterAuthUserDoc>("user")
      .findOne(buildUserIdFilter(req.user.id));

    if (!user) {
      throw new AppError("User profile not found", 404);
    }

    res.status(200).json({
      success: true,
      message: "Profile fetched successfully",
      data: mapProfile(user),
    });
  } catch (error) {
    next(error);
  }
}

export async function updateProfile(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401);
    }

    if (req.body && typeof req.body === "object") {
      if ("email" in req.body || "role" in req.body) {
        throw new AppError("Updating email or role is not allowed", 400);
      }
    }

    const parsed = updateProfileSchema.parse(req.body);
    const updates: Record<string, unknown> = {};

    if (parsed.name !== undefined) updates.name = parsed.name;
    if (parsed.phone !== undefined) updates.phone = parsed.phone;
    if (parsed.image !== undefined) updates.image = parsed.image;

    if (Object.keys(updates).length === 0) {
      throw new AppError("Provide at least one field to update", 400);
    }

    updates.updatedAt = new Date();

    const db = getDb();
    const userCollection = db.collection<BetterAuthUserDoc>("user");
    const filter = buildUserIdFilter(req.user.id);

    const existing = await userCollection.findOne(filter);
    if (!existing) {
      throw new AppError("User profile not found", 404);
    }

    await userCollection.updateOne({ _id: existing._id }, { $set: updates });

    const updated = await userCollection.findOne({ _id: existing._id });
    if (!updated) {
      throw new AppError("User profile not found after update", 404);
    }

    res.status(200).json({
      success: true,
      message: "Profile updated successfully",
      data: mapProfile(updated),
    });
  } catch (error) {
    next(error);
  }
}
