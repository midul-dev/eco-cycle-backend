import type { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { AppError } from "../../middlewares/error.middleware.js";
import { PAYMENT_STATUSES, REQUEST_STATUSES } from "./request.model.js";
import {
  approveCollectionRequest,
  cancelCollectionRequest,
  collectCollectionRequest,
  completeCollectionRequest,
  createCollectionRequest,
  getCollectionRequestById,
  listCollectionRequests,
  reassignCollectionRequest,
  recordItemRecycling,
  rejectCollectionRequest,
  scheduleCollectionRequest,
} from "./request.service.js";

const requestItemSchema = z.object({
  categoryId: z.string().trim().min(1, "Category is required"),
  estimatedWeightKg: z
    .number()
    .finite("Enter a valid weight")
    .min(0.1, "Estimated weight must be at least 0.1 kg"),
  description: z.string().trim().max(500).optional(),
  wasteImage: z
    .union([z.url("Enter a valid image URL"), z.literal("")])
    .optional(),
});

const createRequestSchema = z.object({
  serviceAreaId: z.string().trim().min(1, "Service area is required"),
  pickupAddress: z.string().trim().min(5, "Pickup address must be at least 5 characters"),
  preferredDate: z.string().trim().min(1, "Preferred date is required"),
  preferredTimeSlot: z.string().trim().min(1, "Preferred time slot is required"),
  additionalInstructions: z.string().trim().max(500).optional(),
  items: z.array(requestItemSchema).min(1, "Select at least one waste category"),
});

const listRequestsQuerySchema = z.object({
  search: z.string().trim().optional(),
  status: z.enum(REQUEST_STATUSES).optional(),
  paymentStatus: z.enum(PAYMENT_STATUSES).optional(),
  sort: z.enum(["newest", "oldest"]).default("newest"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
});

const approveRequestSchema = z.object({
  operatorId: z.string().trim().min(1, "Operator is required"),
});

const rejectRequestSchema = z.object({
  rejectionReason: z
    .string()
    .trim()
    .min(1, "Rejection reason is required")
    .max(500, "Rejection reason must be 500 characters or fewer"),
});

const reassignRequestSchema = z.object({
  operatorId: z.string().trim().min(1, "Operator is required"),
});

const scheduleRequestSchema = z.object({
  scheduledDate: z.string().trim().min(1, "Scheduled date is required"),
  scheduledTimeSlot: z.string().trim().min(1, "Scheduled time slot is required"),
});

const collectItemSchema = z.object({
  categoryId: z.string().trim().min(1, "Category ID is required"),
  actualWeightKg: z
    .number()
    .finite("Enter a valid actual weight")
    .min(0, "Actual weight must be 0 or greater"),
});

const collectRequestSchema = z.object({
  items: z.array(collectItemSchema).min(1, "Provide actual weights for request items"),
  collectionProofImage: z
    .union([z.url("Enter a valid proof image URL"), z.literal("")])
    .optional(),
  collectionNotes: z.string().trim().max(1000).optional(),
});

const recordRecyclingSchema = z.object({
  itemCategoryId: z.string().trim().min(1, "Item category ID is required"),
  recyclableWeightKg: z
    .number()
    .finite("Enter a valid recyclable weight")
    .min(0, "Recyclable weight must be 0 or greater"),
  nonRecyclableWeightKg: z
    .number()
    .finite("Enter a valid non-recyclable weight")
    .min(0, "Non-recyclable weight must be 0 or greater"),
  recyclingCenterId: z.string().trim().optional(),
  processingNotes: z.string().trim().max(1000).optional(),
});

function getParamId(req: Request): string {
  const id = req.params.id;
  if (typeof id !== "string" || !id.trim()) {
    throw new AppError("Invalid request ID", 400);
  }
  return id;
}

export async function createRequest(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401);
    }

    const parsed = createRequestSchema.parse(req.body);
    const created = await createCollectionRequest(req.user, parsed);

    res.status(201).json({
      success: true,
      message: "Collection request submitted successfully",
      data: created,
    });
  } catch (error) {
    next(error);
  }
}

export async function getRequests(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401);
    }

    const query = listRequestsQuerySchema.parse(req.query);
    const result = await listCollectionRequests(req.user, query);

    res.status(200).json({
      success: true,
      message: "Collection requests fetched successfully",
      data: result.items,
      meta: result.meta,
    });
  } catch (error) {
    next(error);
  }
}

export async function getRequestById(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401);
    }

    const id = getParamId(req);
    const request = await getCollectionRequestById(req.user, id);

    res.status(200).json({
      success: true,
      message: "Collection request fetched successfully",
      data: request,
    });
  } catch (error) {
    next(error);
  }
}

export async function cancelRequest(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401);
    }

    const id = getParamId(req);
    const updated = await cancelCollectionRequest(req.user, id);

    res.status(200).json({
      success: true,
      message: "Collection request cancelled successfully",
      data: updated,
    });
  } catch (error) {
    next(error);
  }
}

export async function approveRequest(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = getParamId(req);
    const parsed = approveRequestSchema.parse(req.body);
    const updated = await approveCollectionRequest(id, parsed.operatorId);

    res.status(200).json({
      success: true,
      message: "Request approved and operator assigned",
      data: updated,
    });
  } catch (error) {
    next(error);
  }
}

export async function rejectRequest(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = getParamId(req);
    const parsed = rejectRequestSchema.parse(req.body);
    const updated = await rejectCollectionRequest(id, parsed.rejectionReason);

    res.status(200).json({
      success: true,
      message: "Request rejected",
      data: updated,
    });
  } catch (error) {
    next(error);
  }
}

export async function reassignRequest(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = getParamId(req);
    const parsed = reassignRequestSchema.parse(req.body);
    const updated = await reassignCollectionRequest(id, parsed.operatorId);

    res.status(200).json({
      success: true,
      message: "Operator reassigned successfully",
      data: updated,
    });
  } catch (error) {
    next(error);
  }
}

export async function scheduleRequest(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401);
    }

    const id = getParamId(req);
    const parsed = scheduleRequestSchema.parse(req.body);
    const updated = await scheduleCollectionRequest(req.user, id, parsed);

    res.status(200).json({
      success: true,
      message: "Pickup schedule confirmed",
      data: updated,
    });
  } catch (error) {
    next(error);
  }
}

export async function collectRequest(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401);
    }

    if (req.body && typeof req.body === "object") {
      if ("finalFee" in req.body || "unitPrice" in req.body) {
        throw new AppError("Operators cannot set or modify unitPrice or finalFee", 400);
      }
      const rawItems = (req.body as { items?: unknown }).items;
      if (Array.isArray(rawItems)) {
        for (const entry of rawItems) {
          if (entry && typeof entry === "object" && ("unitPrice" in entry || "finalFee" in entry)) {
            throw new AppError("Operators cannot set or modify unitPrice or finalFee", 400);
          }
        }
      }
    }

    const id = getParamId(req);
    const parsed = collectRequestSchema.parse(req.body);
    const updated = await collectCollectionRequest(req.user, id, parsed);

    res.status(200).json({
      success: true,
      message: "Collection recorded and final fee calculated",
      data: updated,
    });
  } catch (error) {
    next(error);
  }
}

export async function recordRecycling(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401);
    }

    const id = getParamId(req);
    const parsed = recordRecyclingSchema.parse(req.body);
    const updated = await recordItemRecycling(req.user, id, parsed);

    res.status(200).json({
      success: true,
      message: "Recycling record saved and marked PROCESSED",
      data: updated,
    });
  } catch (error) {
    next(error);
  }
}

export async function completeRequest(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401);
    }

    const id = getParamId(req);
    const updated = await completeCollectionRequest(req.user, id);

    res.status(200).json({
      success: true,
      message: "Request marked as completed",
      data: updated,
    });
  } catch (error) {
    next(error);
  }
}
