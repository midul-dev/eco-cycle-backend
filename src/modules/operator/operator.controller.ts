import type { Request, Response, NextFunction } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { env } from "../../config/env.js";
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
  createdAt?: Date;
  updatedAt?: Date;
}

const createOperatorSchema = z.object({
  name: z.string().trim().min(2, "Full name must be at least 2 characters"),
  email: z.email("Enter a valid email address").transform((val) => val.toLowerCase()),
  phone: z.string().trim().min(7, "Enter a valid phone number"),
  password: z.string().min(8, "Temporary password must be at least 8 characters"),
});

const updateOperatorSchema = z.object({
  name: z.string().trim().min(2, "Full name must be at least 2 characters").optional(),
  phone: z.string().trim().min(7, "Enter a valid phone number").optional(),
  isActive: z.boolean().optional(),
});

function getDb() {
  const db = mongoose.connection.db;
  if (!db) {
    throw new AppError("Database connection not ready", 500);
  }
  return db;
}

function buildUserFilter(id: string): Record<string, unknown> {
  if (mongoose.Types.ObjectId.isValid(id)) {
    return {
      role: "OPERATOR",
      $or: [{ _id: new mongoose.Types.ObjectId(id) }, { id }],
    };
  }
  return { role: "OPERATOR", id };
}

function mapOperator(doc: BetterAuthUserDoc, assignedRequestCount: number) {
  const id = typeof doc.id === "string" && doc.id ? doc.id : doc._id.toString();
  return {
    id,
    name: doc.name,
    email: doc.email,
    phone: doc.phone ?? "",
    image: doc.image ?? null,
    role: doc.role,
    isActive: doc.isActive ?? true,
    assignedRequestCount,
    createdAt: doc.createdAt ?? null,
    updatedAt: doc.updatedAt ?? null,
  };
}

export async function getOperators(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const db = getDb();
    const operators = await db
      .collection<BetterAuthUserDoc>("user")
      .find({ role: "OPERATOR" })
      .sort({ createdAt: -1 })
      .toArray();

    const countRows = await db
      .collection("collection_requests")
      .aggregate<{ _id: string; count: number }>([
        { $match: { operatorId: { $ne: null } } },
        { $group: { _id: "$operatorId", count: { $sum: 1 } } },
      ])
      .toArray();

    const countMap = new Map<string, number>();
    for (const row of countRows) {
      if (typeof row._id === "string") {
        countMap.set(row._id, row.count);
      }
    }

    const data = operators.map((op) => {
      const id = typeof op.id === "string" && op.id ? op.id : op._id.toString();
      return mapOperator(op, countMap.get(id) ?? 0);
    });

    res.status(200).json({
      success: true,
      message: "Operators fetched successfully",
      data,
    });
  } catch (error) {
    next(error);
  }
}

export async function createOperator(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = createOperatorSchema.parse(req.body);
    const db = getDb();
    const userCollection = db.collection<BetterAuthUserDoc>("user");

    const existing = await userCollection.findOne({ email: parsed.email });
    if (existing) {
      throw new AppError("A user with this email already exists", 409);
    }

    const signupRes = await fetch(`${env.BETTER_AUTH_URL}/api/auth/sign-up/email`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: env.FRONTEND_URL,
      },
      body: JSON.stringify({
        name: parsed.name,
        email: parsed.email,
        password: parsed.password,
        phone: parsed.phone,
      }),
    });

    if (!signupRes.ok) {
      let message = "Failed to create operator account in auth service";
      try {
        const body = (await signupRes.json()) as { message?: string };
        if (body.message) message = body.message;
      } catch {
        // ignore JSON parse failure
      }
      throw new AppError(message, signupRes.status >= 400 && signupRes.status < 500 ? signupRes.status : 502);
    }

    const updateResult = await userCollection.updateOne(
      { email: parsed.email },
      {
        $set: {
          role: "OPERATOR",
          phone: parsed.phone,
          isActive: true,
          updatedAt: new Date(),
        },
      },
    );

    if (updateResult.matchedCount !== 1) {
      throw new AppError("Failed to assign OPERATOR role to the created user", 500);
    }

    const created = await userCollection.findOne({ email: parsed.email });
    if (!created) {
      throw new AppError("Operator was created but could not be reloaded", 500);
    }

    res.status(201).json({
      success: true,
      message: "Operator created successfully",
      data: mapOperator(created, 0),
    });
  } catch (error) {
    next(error);
  }
}

export async function updateOperator(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params.id;
    if (typeof id !== "string" || !id.trim()) {
      throw new AppError("Invalid operator ID", 400);
    }

    const parsed = updateOperatorSchema.parse(req.body);
    const db = getDb();
    const userCollection = db.collection<BetterAuthUserDoc>("user");

    const filter = buildUserFilter(id);
    const existing = await userCollection.findOne(filter);
    if (!existing) {
      throw new AppError("Operator not found", 404);
    }

    const updates: Record<string, unknown> = {
      updatedAt: new Date(),
    };
    if (parsed.name !== undefined) updates.name = parsed.name;
    if (parsed.phone !== undefined) updates.phone = parsed.phone;
    if (parsed.isActive !== undefined) updates.isActive = parsed.isActive;

    await userCollection.updateOne({ _id: existing._id }, { $set: updates });

    const updated = await userCollection.findOne({ _id: existing._id });
    if (!updated) {
      throw new AppError("Operator not found after update", 404);
    }

    const resolvedId = typeof updated.id === "string" && updated.id ? updated.id : updated._id.toString();
    const assignedCount = await db
      .collection("collection_requests")
      .countDocuments({ operatorId: resolvedId });

    if (parsed.isActive === false) {
      await db.collection("session").deleteMany({
        $or: [{ userId: resolvedId }, { userId: existing._id }],
      });
    }

    res.status(200).json({
      success: true,
      message: "Operator updated successfully",
      data: mapOperator(updated, assignedCount),
    });
  } catch (error) {
    next(error);
  }
}

export async function deleteOperator(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params.id;
    if (typeof id !== "string" || !id.trim()) {
      throw new AppError("Invalid operator ID", 400);
    }

    const db = getDb();
    const userCollection = db.collection<BetterAuthUserDoc>("user");
    const existing = await userCollection.findOne(buildUserFilter(id));

    if (!existing) {
      throw new AppError("Operator not found", 404);
    }

    const resolvedId =
      typeof existing.id === "string" && existing.id ? existing.id : existing._id.toString();

    const assignedCount = await db
      .collection("collection_requests")
      .countDocuments({ operatorId: resolvedId });

    if (assignedCount > 0) {
      await userCollection.updateOne(
        { _id: existing._id },
        { $set: { isActive: false, updatedAt: new Date() } },
      );
      await db.collection("session").deleteMany({
        $or: [{ userId: resolvedId }, { userId: existing._id }],
      });

      const deactivated = await userCollection.findOne({ _id: existing._id });
      res.status(200).json({
        success: true,
        message: "Operator has assigned requests and was deactivated instead",
        data: deactivated ? mapOperator(deactivated, assignedCount) : null,
      });
      return;
    }

    await db.collection("session").deleteMany({
      $or: [{ userId: resolvedId }, { userId: existing._id }],
    });
    await db.collection("account").deleteMany({
      $or: [{ userId: resolvedId }, { userId: existing._id }],
    });
    await userCollection.deleteOne({ _id: existing._id });

    res.status(200).json({
      success: true,
      message: "Operator deleted successfully",
      data: null,
    });
  } catch (error) {
    next(error);
  }
}
