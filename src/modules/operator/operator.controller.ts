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
  serviceAreaId?: mongoose.Types.ObjectId | string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

interface ServiceAreaSummary {
  _id: string;
  name: string;
  city: string;
}

interface ServiceAreaDoc {
  _id: mongoose.Types.ObjectId;
  name: string;
  city: string;
  isActive?: boolean;
}

const createOperatorSchema = z.object({
  name: z.string().trim().min(2, "Full name must be at least 2 characters"),
  email: z.email("Enter a valid email address").transform((val) => val.toLowerCase()),
  phone: z.string().trim().min(7, "Enter a valid phone number"),
  password: z.string().min(8, "Temporary password must be at least 8 characters"),
  serviceAreaId: z.string().trim().optional().nullable(),
});

const updateOperatorSchema = z.object({
  name: z.string().trim().min(2, "Full name must be at least 2 characters").optional(),
  phone: z.string().trim().min(7, "Enter a valid phone number").optional(),
  isActive: z.boolean().optional(),
  serviceAreaId: z.string().trim().optional().nullable(),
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

async function resolveServiceAreaInput(
  db: NonNullable<typeof mongoose.connection.db>,
  rawAreaId: string | null | undefined,
  existingAreaId?: string | null,
): Promise<{ serviceAreaId: mongoose.Types.ObjectId | null; serviceArea: ServiceAreaSummary | null }> {
  if (!rawAreaId) {
    return { serviceAreaId: null, serviceArea: null };
  }
  if (!mongoose.Types.ObjectId.isValid(rawAreaId)) {
    throw new AppError("Invalid service area ID", 400);
  }
  const objectId = new mongoose.Types.ObjectId(rawAreaId);
  const area = await db.collection<ServiceAreaDoc>("service_areas").findOne({ _id: objectId });
  if (!area) {
    throw new AppError("Selected service area not found", 404);
  }
  if (area.isActive === false && rawAreaId !== existingAreaId) {
    throw new AppError("Selected service area is inactive", 400);
  }
  return {
    serviceAreaId: objectId,
    serviceArea: { _id: area._id.toString(), name: area.name, city: area.city },
  };
}

function getServiceAreaIdString(value: BetterAuthUserDoc["serviceAreaId"]): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : value.toString();
}

function mapOperator(
  doc: BetterAuthUserDoc,
  assignedRequestCount: number,
  serviceArea: ServiceAreaSummary | null = null,
) {
  const id = typeof doc.id === "string" && doc.id ? doc.id : doc._id.toString();
  const serviceAreaId = serviceArea ? serviceArea._id : getServiceAreaIdString(doc.serviceAreaId);
  return {
    id,
    name: doc.name,
    email: doc.email,
    phone: doc.phone ?? "",
    image: doc.image ?? null,
    role: doc.role,
    isActive: doc.isActive ?? true,
    serviceAreaId,
    serviceArea,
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

    const areaObjectIds: mongoose.Types.ObjectId[] = [];
    for (const op of operators) {
      const areaIdStr = getServiceAreaIdString(op.serviceAreaId);
      if (areaIdStr && mongoose.Types.ObjectId.isValid(areaIdStr)) {
        areaObjectIds.push(new mongoose.Types.ObjectId(areaIdStr));
      }
    }

    const areaMap = new Map<string, ServiceAreaSummary>();
    if (areaObjectIds.length > 0) {
      const areas = await db
        .collection<ServiceAreaDoc>("service_areas")
        .find({ _id: { $in: areaObjectIds } })
        .toArray();
      for (const area of areas) {
        areaMap.set(area._id.toString(), {
          _id: area._id.toString(),
          name: area.name,
          city: area.city,
        });
      }
    }

    const data = operators.map((op) => {
      const id = typeof op.id === "string" && op.id ? op.id : op._id.toString();
      const areaIdStr = getServiceAreaIdString(op.serviceAreaId);
      return mapOperator(op, countMap.get(id) ?? 0, areaIdStr ? (areaMap.get(areaIdStr) ?? null) : null);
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

    const { serviceAreaId, serviceArea } = await resolveServiceAreaInput(db, parsed.serviceAreaId);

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
          serviceAreaId,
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
      data: mapOperator(created, 0, serviceArea),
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
    if (parsed.serviceAreaId !== undefined) {
      const existingAreaId = getServiceAreaIdString(existing.serviceAreaId);
      const resolvedArea = await resolveServiceAreaInput(db, parsed.serviceAreaId, existingAreaId);
      updates.serviceAreaId = resolvedArea.serviceAreaId;
    }

    await userCollection.updateOne({ _id: existing._id }, { $set: updates });

    const updated = await userCollection.findOne({ _id: existing._id });
    if (!updated) {
      throw new AppError("Operator not found after update", 404);
    }

    const updatedAreaId = getServiceAreaIdString(updated.serviceAreaId);
    let updatedArea: ServiceAreaSummary | null = null;
    if (updatedAreaId && mongoose.Types.ObjectId.isValid(updatedAreaId)) {
      const areaDoc = await db
        .collection<ServiceAreaDoc>("service_areas")
        .findOne({ _id: new mongoose.Types.ObjectId(updatedAreaId) });
      if (areaDoc) {
        updatedArea = {
          _id: areaDoc._id.toString(),
          name: areaDoc.name,
          city: areaDoc.city,
        };
      }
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
      data: mapOperator(updated, assignedCount, updatedArea),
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
    const idCandidates = Array.from(new Set([resolvedId, existing._id.toString()]));

    const assignedCount = await db
      .collection("collection_requests")
      .countDocuments({ operatorId: { $in: idCandidates } });

    const sessionUserFilter = {
      $or: [
        { userId: { $in: idCandidates } },
        { userId: existing._id },
      ],
    };

    if (assignedCount > 0) {
      await userCollection.updateOne(
        { _id: existing._id },
        { $set: { isActive: false, updatedAt: new Date() } },
      );
      await db.collection("session").deleteMany(sessionUserFilter);

      const deactivated = await userCollection.findOne({ _id: existing._id });
      let areaSummary: ServiceAreaSummary | null = null;
      const areaIdStr = deactivated ? getServiceAreaIdString(deactivated.serviceAreaId) : null;
      if (areaIdStr && mongoose.Types.ObjectId.isValid(areaIdStr)) {
        const areaDoc = await db
          .collection<ServiceAreaDoc>("service_areas")
          .findOne({ _id: new mongoose.Types.ObjectId(areaIdStr) });
        if (areaDoc) {
          areaSummary = { _id: areaDoc._id.toString(), name: areaDoc.name, city: areaDoc.city };
        }
      }
      res.status(200).json({
        success: true,
        message: "Operator has existing collection records and was deactivated instead",
        data: deactivated ? mapOperator(deactivated, assignedCount, areaSummary) : null,
      });
      return;
    }

    await db.collection("session").deleteMany(sessionUserFilter);
    await db.collection("account").deleteMany(sessionUserFilter);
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
