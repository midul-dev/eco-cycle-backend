import mongoose from "mongoose";
import type { AuthenticatedUser } from "../../middlewares/auth.middleware.js";
import { AppError } from "../../middlewares/error.middleware.js";
import { ServiceArea } from "../area/area.model.js";
import { WasteCategory } from "../category/category.model.js";
import {
  CollectionRequest,
  type PaymentStatus,
  type RequestStatus,
} from "./request.model.js";

export interface CreateRequestItemInput {
  categoryId: string;
  estimatedWeightKg: number;
  description?: string;
  wasteImage?: string;
}

export interface CreateRequestInput {
  serviceAreaId: string;
  pickupAddress: string;
  preferredDate: string;
  preferredTimeSlot: string;
  additionalInstructions?: string;
  items: CreateRequestItemInput[];
}

export interface ListRequestsQuery {
  search?: string;
  status?: RequestStatus;
  paymentStatus?: PaymentStatus;
  sort: "newest" | "oldest";
  page: number;
  limit: number;
}

interface CounterDoc {
  _id: string;
  seq: number;
}

interface ActiveCategoryRecord {
  _id: mongoose.Types.ObjectId;
  name: string;
  pricePerKg: number;
  isActive: boolean;
}

const CANCELLABLE_STATUSES = new Set<RequestStatus>([
  "REQUESTED",
  "APPROVED",
  "SCHEDULED",
]);

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

async function generateRequestNumber(): Promise<string> {
  const db = mongoose.connection.db;
  if (!db) {
    throw new AppError("Database connection not ready", 500);
  }

  const year = new Date().getFullYear();
  const counterId = `requestNumber-${year}`;

  const counter = await db
    .collection<CounterDoc>("counters")
    .findOneAndUpdate(
      { _id: counterId },
      { $inc: { seq: 1 } },
      { upsert: true, returnDocument: "after" },
    );

  const seq = counter?.seq ?? 1;
  return `ECO-${year}-${String(seq).padStart(4, "0")}`;
}

export async function createCollectionRequest(
  user: AuthenticatedUser,
  input: CreateRequestInput,
) {
  if (!mongoose.Types.ObjectId.isValid(input.serviceAreaId)) {
    throw new AppError("Invalid service area ID", 400);
  }

  const serviceArea = await ServiceArea.findOne({
    _id: input.serviceAreaId,
    isActive: true,
  });

  if (!serviceArea) {
    throw new AppError("Selected service area is unavailable or inactive", 400);
  }

  const uniqueCategoryIds = new Set<string>();
  for (const item of input.items) {
    if (!mongoose.Types.ObjectId.isValid(item.categoryId)) {
      throw new AppError("Invalid waste category ID", 400);
    }
    if (uniqueCategoryIds.has(item.categoryId)) {
      throw new AppError("Duplicate waste category in request items", 400);
    }
    uniqueCategoryIds.add(item.categoryId);
  }

  const categoryIds = Array.from(uniqueCategoryIds);
  const categories = await WasteCategory.find({
    _id: { $in: categoryIds },
    isActive: true,
  }).lean<ActiveCategoryRecord[]>();

  if (categories.length !== categoryIds.length) {
    throw new AppError("One or more selected waste categories are unavailable or inactive", 400);
  }

  const categoryMap = new Map<string, ActiveCategoryRecord>();
  for (const category of categories) {
    categoryMap.set(category._id.toString(), category);
  }

  let estimatedFee = 0;
  const items = input.items.map((item) => {
    const category = categoryMap.get(item.categoryId);
    if (!category) {
      throw new AppError("Selected waste category not found", 400);
    }

    const unitPrice = category.pricePerKg;
    estimatedFee += item.estimatedWeightKg * unitPrice;

    return {
      categoryId: category._id,
      categoryName: category.name,
      unitPrice,
      estimatedWeightKg: item.estimatedWeightKg,
      actualWeightKg: null,
      description: item.description?.trim() ?? "",
      wasteImage: item.wasteImage?.trim() ?? "",
      recycling: {
        recyclableWeightKg: 0,
        nonRecyclableWeightKg: 0,
        recyclingCenterId: null,
        processingNotes: "",
        processingStatus: "PENDING" as const,
      },
    };
  });

  const preferredDate = new Date(input.preferredDate);
  if (Number.isNaN(preferredDate.getTime())) {
    throw new AppError("Invalid preferred pickup date", 400);
  }

  const requestNumber = await generateRequestNumber();

  const created = await CollectionRequest.create({
    requestNumber,
    customerId: user.id,
    operatorId: null,
    serviceAreaId: serviceArea._id,
    pickupAddress: input.pickupAddress.trim(),
    preferredDate,
    preferredTimeSlot: input.preferredTimeSlot.trim(),
    additionalInstructions: input.additionalInstructions?.trim() ?? "",
    items,
    estimatedFee: roundCurrency(estimatedFee),
    finalFee: null,
    requestStatus: "REQUESTED",
    paymentStatus: "UNPAID",
  });

  return CollectionRequest.findById(created._id).populate("serviceAreaId", "name city isActive");
}

export async function listCollectionRequests(
  user: AuthenticatedUser,
  query: ListRequestsQuery,
) {
  const filter: Record<string, unknown> = {};

  if (user.role === "CUSTOMER") {
    filter.customerId = user.id;
  } else if (user.role === "OPERATOR") {
    filter.operatorId = user.id;
  }

  if (query.status) {
    filter.requestStatus = query.status;
  }

  if (query.paymentStatus) {
    filter.paymentStatus = query.paymentStatus;
  }

  if (query.search && query.search.trim()) {
    filter.requestNumber = {
      $regex: escapeRegex(query.search.trim()),
      $options: "i",
    };
  }

  const sortDirection = query.sort === "oldest" ? 1 : -1;
  const skip = (query.page - 1) * query.limit;

  const [items, total] = await Promise.all([
    CollectionRequest.find(filter)
      .populate("serviceAreaId", "name city isActive")
      .sort({ createdAt: sortDirection })
      .skip(skip)
      .limit(query.limit),
    CollectionRequest.countDocuments(filter),
  ]);

  return {
    items,
    meta: {
      page: query.page,
      limit: query.limit,
      total,
    },
  };
}

export async function getCollectionRequestById(user: AuthenticatedUser, id: string) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError("Invalid request ID", 400);
  }

  const request = await CollectionRequest.findById(id).populate(
    "serviceAreaId",
    "name city isActive",
  );

  if (!request) {
    throw new AppError("Collection request not found", 404);
  }

  const isOwner = request.customerId === user.id;
  const isAssignedOperator = request.operatorId === user.id;
  const isAdmin = user.role === "ADMIN";

  if (!isOwner && !isAssignedOperator && !isAdmin) {
    throw new AppError("Forbidden: You do not have access to this request", 403);
  }

  return request;
}

export async function cancelCollectionRequest(user: AuthenticatedUser, id: string) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError("Invalid request ID", 400);
  }

  const request = await CollectionRequest.findById(id);

  if (!request) {
    throw new AppError("Collection request not found", 404);
  }

  if (user.role === "CUSTOMER" && request.customerId !== user.id) {
    throw new AppError("Forbidden: You can only cancel your own requests", 403);
  }

  if (!CANCELLABLE_STATUSES.has(request.requestStatus as RequestStatus)) {
    throw new AppError(
      `Request cannot be cancelled when status is ${request.requestStatus}`,
      400,
    );
  }

  request.requestStatus = "CANCELLED";
  await request.save();

  return CollectionRequest.findById(request._id).populate(
    "serviceAreaId",
    "name city isActive",
  );
}
