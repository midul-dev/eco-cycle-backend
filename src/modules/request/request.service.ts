import mongoose from "mongoose";
import type { AuthenticatedUser } from "../../middlewares/auth.middleware.js";
import { AppError } from "../../middlewares/error.middleware.js";
import { ServiceArea } from "../area/area.model.js";
import { WasteCategory } from "../category/category.model.js";
import { RecyclingCenter } from "../recycling-center/recycling-center.model.js";
import { createNotification } from "../notification/notification.controller.js";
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

interface BetterAuthUserDoc {
  _id: mongoose.Types.ObjectId | string;
  id?: string;
  name: string;
  email: string;
  phone?: string | null;
  role: string;
  isActive?: boolean;
}

export interface UserSummary {
  id: string;
  name: string;
  email: string;
  phone: string;
}

const CANCELLABLE_STATUSES = new Set<RequestStatus>([
  "REQUESTED",
  "APPROVED",
  "SCHEDULED",
]);

const REJECTABLE_STATUSES = new Set<RequestStatus>([
  "REQUESTED",
  "APPROVED",
  "SCHEDULED",
]);

const REASSIGNABLE_STATUSES = new Set<RequestStatus>([
  "APPROVED",
  "SCHEDULED",
]);

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

function resolveUserId(doc: BetterAuthUserDoc): string {
  return typeof doc.id === "string" && doc.id ? doc.id : doc._id.toString();
}

function toUserSummary(doc: BetterAuthUserDoc): UserSummary {
  return {
    id: resolveUserId(doc),
    name: doc.name,
    email: doc.email,
    phone: doc.phone ?? "",
  };
}

function getDb() {
  const db = mongoose.connection.db;
  if (!db) {
    throw new AppError("Database connection not ready", 500);
  }
  return db;
}

async function findActiveOperator(operatorId: string): Promise<UserSummary> {
  const db = getDb();
  const filter: Record<string, unknown> = mongoose.Types.ObjectId.isValid(operatorId)
    ? {
        role: "OPERATOR",
        isActive: true,
        $or: [{ _id: new mongoose.Types.ObjectId(operatorId) }, { id: operatorId }],
      }
    : {
        role: "OPERATOR",
        isActive: true,
        id: operatorId,
      };

  const operator = await db.collection<BetterAuthUserDoc>("user").findOne(filter);
  if (!operator) {
    throw new AppError("Selected operator was not found or is inactive", 400);
  }

  return toUserSummary(operator);
}

async function loadUserSummaryMap(ids: string[]): Promise<Map<string, UserSummary>> {
  const map = new Map<string, UserSummary>();
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  if (uniqueIds.length === 0) return map;

  const objectIds = uniqueIds
    .filter((id) => mongoose.Types.ObjectId.isValid(id))
    .map((id) => new mongoose.Types.ObjectId(id));

  const orConditions: Record<string, unknown>[] = [{ id: { $in: uniqueIds } }];
  if (objectIds.length > 0) {
    orConditions.push({ _id: { $in: objectIds } });
  }

  const db = getDb();
  const users = await db
    .collection<BetterAuthUserDoc>("user")
    .find({ $or: orConditions })
    .toArray();

  for (const user of users) {
    const summary = toUserSummary(user);
    map.set(summary.id, summary);
    map.set(user._id.toString(), summary);
  }

  return map;
}

async function enrichRequestsWithUsers(
  docs: Array<{ toObject: () => Record<string, unknown> }>,
) {
  const plainDocs = docs.map((doc) => doc.toObject());
  const userIds: string[] = [];

  for (const doc of plainDocs) {
    if (typeof doc.customerId === "string") userIds.push(doc.customerId);
    if (typeof doc.operatorId === "string") userIds.push(doc.operatorId);
  }

  const userMap = await loadUserSummaryMap(userIds);

  return plainDocs.map((doc) => {
    const customerId = typeof doc.customerId === "string" ? doc.customerId : "";
    const operatorId = typeof doc.operatorId === "string" ? doc.operatorId : "";
    return {
      ...doc,
      customer: userMap.get(customerId) ?? null,
      operator: operatorId ? userMap.get(operatorId) ?? null : null,
    };
  });
}

async function notifyAdminsNewRequest(
  requestNumber: string,
  requestId: mongoose.Types.ObjectId,
  customerEmail: string,
) {
  const db = getDb();
  const admins = await db
    .collection<BetterAuthUserDoc>("user")
    .find({ role: "ADMIN", isActive: { $ne: false } })
    .toArray();

  await Promise.all(
    admins.map((admin) =>
      createNotification({
        userId: resolveUserId(admin),
        title: "New Pickup Request",
        message: `Request ${requestNumber} was submitted by ${customerEmail}.`,
        type: "REQUEST",
        requestId,
      }),
    ),
  );
}

async function generateRequestNumber(): Promise<string> {
  const db = getDb();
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

async function loadEnrichedRequestById(id: string) {
  const request = await CollectionRequest.findById(id).populate(
    "serviceAreaId",
    "name city isActive",
  );
  if (!request) {
    throw new AppError("Collection request not found", 404);
  }
  const [enriched] = await enrichRequestsWithUsers([request]);
  return enriched;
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

  // Allow today across all timezones while rejecting genuinely past dates
  const minAllowedTime = Date.now() - 24 * 60 * 60 * 1000;
  if (preferredDate.getTime() < minAllowedTime) {
    throw new AppError("Preferred pickup date cannot be in the past", 400);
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

  await notifyAdminsNewRequest(requestNumber, created._id, user.email);

  return loadEnrichedRequestById(created._id.toString());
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
    const regex = new RegExp(escapeRegex(query.search.trim()), "i");

    if (user.role === "ADMIN") {
      const db = getDb();
      const matchingCustomers = await db
        .collection<BetterAuthUserDoc>("user")
        .find({ name: regex })
        .project<Pick<BetterAuthUserDoc, "_id" | "id">>({ _id: 1, id: 1 })
        .toArray();

      const customerIds = matchingCustomers.flatMap((doc) => {
        const ids = [doc._id.toString()];
        if (typeof doc.id === "string" && doc.id) ids.push(doc.id);
        return ids;
      });

      const orFilters: Record<string, unknown>[] = [{ requestNumber: regex }];
      if (customerIds.length > 0) {
        orFilters.push({ customerId: { $in: Array.from(new Set(customerIds)) } });
      }
      filter.$or = orFilters;
    } else {
      filter.requestNumber = regex;
    }
  }

  const sortDirection = query.sort === "oldest" ? 1 : -1;
  const skip = (query.page - 1) * query.limit;

  const [docs, total] = await Promise.all([
    CollectionRequest.find(filter)
      .populate("serviceAreaId", "name city isActive")
      .sort({ createdAt: sortDirection })
      .skip(skip)
      .limit(query.limit),
    CollectionRequest.countDocuments(filter),
  ]);

  const items = await enrichRequestsWithUsers(docs);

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

  const [enriched] = await enrichRequestsWithUsers([request]);
  return enriched;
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

  return loadEnrichedRequestById(request._id.toString());
}

export async function approveCollectionRequest(id: string, operatorId: string) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError("Invalid request ID", 400);
  }

  const request = await CollectionRequest.findById(id);
  if (!request) {
    throw new AppError("Collection request not found", 404);
  }

  if (request.requestStatus !== "REQUESTED") {
    throw new AppError(
      `Only REQUESTED requests can be approved (current status: ${request.requestStatus})`,
      400,
    );
  }

  const operator = await findActiveOperator(operatorId);

  request.operatorId = operator.id;
  request.requestStatus = "APPROVED";
  await request.save();

  await Promise.all([
    createNotification({
      userId: request.customerId,
      title: "Request Approved",
      message: `Your pickup request ${request.requestNumber} has been approved and assigned to ${operator.name}.`,
      type: "STATUS",
      requestId: request._id,
    }),
    createNotification({
      userId: operator.id,
      title: "New Pickup Assignment",
      message: `You have been assigned pickup request ${request.requestNumber}.`,
      type: "REQUEST",
      requestId: request._id,
    }),
  ]);

  return loadEnrichedRequestById(request._id.toString());
}

export async function rejectCollectionRequest(id: string, rejectionReason: string) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError("Invalid request ID", 400);
  }

  const request = await CollectionRequest.findById(id);
  if (!request) {
    throw new AppError("Collection request not found", 404);
  }

  if (!REJECTABLE_STATUSES.has(request.requestStatus as RequestStatus)) {
    throw new AppError(
      `Request cannot be rejected when status is ${request.requestStatus}`,
      400,
    );
  }

  request.rejectionReason = rejectionReason.trim();
  request.requestStatus = "REJECTED";
  await request.save();

  await createNotification({
    userId: request.customerId,
    title: "Request Rejected",
    message: `Your pickup request ${request.requestNumber} was rejected. Reason: ${request.rejectionReason}`,
    type: "STATUS",
    requestId: request._id,
  });

  return loadEnrichedRequestById(request._id.toString());
}

export async function reassignCollectionRequest(id: string, operatorId: string) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError("Invalid request ID", 400);
  }

  const request = await CollectionRequest.findById(id);
  if (!request) {
    throw new AppError("Collection request not found", 404);
  }

  if (!REASSIGNABLE_STATUSES.has(request.requestStatus as RequestStatus)) {
    throw new AppError(
      `Operator can only be reassigned when status is APPROVED or SCHEDULED (current: ${request.requestStatus})`,
      400,
    );
  }

  const operator = await findActiveOperator(operatorId);

  if (request.operatorId === operator.id) {
    throw new AppError("Request is already assigned to this operator", 400);
  }

  request.operatorId = operator.id;
  await request.save();

  await Promise.all([
    createNotification({
      userId: operator.id,
      title: "Pickup Request Reassigned",
      message: `Pickup request ${request.requestNumber} has been assigned to you.`,
      type: "REQUEST",
      requestId: request._id,
    }),
    createNotification({
      userId: request.customerId,
      title: "Operator Updated",
      message: `A new operator (${operator.name}) has been assigned to your request ${request.requestNumber}.`,
      type: "STATUS",
      requestId: request._id,
    }),
  ]);

  return loadEnrichedRequestById(request._id.toString());
}

export interface ScheduleRequestInput {
  scheduledDate: string;
  scheduledTimeSlot: string;
}

export interface CollectItemInput {
  categoryId: string;
  actualWeightKg: number;
}

export interface CollectRequestInput {
  items: CollectItemInput[];
  collectionProofImage?: string;
  collectionNotes?: string;
}

export async function scheduleCollectionRequest(
  user: AuthenticatedUser,
  id: string,
  input: ScheduleRequestInput,
) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError("Invalid request ID", 400);
  }

  const request = await CollectionRequest.findById(id);
  if (!request) {
    throw new AppError("Collection request not found", 404);
  }

  if (request.operatorId !== user.id) {
    throw new AppError("Forbidden: This request is not assigned to you", 403);
  }

  if (request.requestStatus !== "APPROVED") {
    throw new AppError(
      `Only APPROVED requests can be scheduled (current status: ${request.requestStatus})`,
      400,
    );
  }

  const scheduledDate = new Date(input.scheduledDate);
  if (Number.isNaN(scheduledDate.getTime())) {
    throw new AppError("Invalid scheduled date", 400);
  }

  request.scheduledDate = scheduledDate;
  request.scheduledTimeSlot = input.scheduledTimeSlot.trim();
  request.requestStatus = "SCHEDULED";
  await request.save();

  await createNotification({
    userId: request.customerId,
    title: "Pickup Scheduled",
    message: `Your pickup request ${request.requestNumber} is scheduled for ${scheduledDate.toLocaleDateString()} (${request.scheduledTimeSlot}).`,
    type: "STATUS",
    requestId: request._id,
  });

  return loadEnrichedRequestById(request._id.toString());
}

export async function collectCollectionRequest(
  user: AuthenticatedUser,
  id: string,
  input: CollectRequestInput,
) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError("Invalid request ID", 400);
  }

  const request = await CollectionRequest.findById(id);
  if (!request) {
    throw new AppError("Collection request not found", 404);
  }

  if (request.operatorId !== user.id) {
    throw new AppError("Forbidden: This request is not assigned to you", 403);
  }

  if (request.requestStatus !== "SCHEDULED") {
    throw new AppError(
      `Only SCHEDULED requests can be marked collected (current status: ${request.requestStatus})`,
      400,
    );
  }

  const weightByCategoryId = new Map<string, number>();
  for (const entry of input.items) {
    if (weightByCategoryId.has(entry.categoryId)) {
      throw new AppError("Duplicate categoryId in collection items", 400);
    }
    weightByCategoryId.set(entry.categoryId, entry.actualWeightKg);
  }

  if (weightByCategoryId.size !== request.items.length) {
    throw new AppError(
      "Actual weight must be provided for every waste category in the request",
      400,
    );
  }

  let calculatedFinalFee = 0;

  for (const item of request.items) {
    const categoryId = item.categoryId.toString();
    const actualWeightKg = weightByCategoryId.get(categoryId);

    if (actualWeightKg === undefined) {
      throw new AppError(
        `Missing actual weight for category ${item.categoryName}`,
        400,
      );
    }

    item.actualWeightKg = actualWeightKg;
    calculatedFinalFee += actualWeightKg * item.unitPrice;
  }

  const finalFee = roundCurrency(calculatedFinalFee);
  if (finalFee <= 0) {
    throw new AppError(
      "Collected weights must result in a final fee greater than 0",
      400,
    );
  }

  request.finalFee = finalFee;
  request.collectedAt = new Date();
  request.collectionProofImage = input.collectionProofImage?.trim() ?? "";
  request.collectionNotes = input.collectionNotes?.trim() ?? "";
  // Transition directly into AWAITING_PAYMENT; keep paymentStatus separate as UNPAID
  request.requestStatus = "AWAITING_PAYMENT";
  request.paymentStatus = "UNPAID";
  await request.save();

  await createNotification({
    userId: request.customerId,
    title: "Waste Collected — Payment Ready",
    message: `Request ${request.requestNumber} has been collected and weighed. Final fee: $${finalFee.toFixed(2)}.`,
    type: "PAYMENT",
    requestId: request._id,
  });

  return loadEnrichedRequestById(request._id.toString());
}

export interface RecordRecyclingInput {
  itemCategoryId: string;
  recyclableWeightKg: number;
  nonRecyclableWeightKg: number;
  recyclingCenterId?: string;
  processingNotes?: string;
}

export async function recordItemRecycling(
  user: AuthenticatedUser,
  id: string,
  input: RecordRecyclingInput,
) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError("Invalid request ID", 400);
  }

  const request = await CollectionRequest.findById(id);
  if (!request) {
    throw new AppError("Collection request not found", 404);
  }

  if (request.operatorId !== user.id) {
    throw new AppError("Forbidden: This request is not assigned to you", 403);
  }

  if (request.requestStatus !== "PAID") {
    throw new AppError(
      `Recycling can only be recorded when request status is PAID (current: ${request.requestStatus})`,
      400,
    );
  }

  const item = request.items.find(
    (entry: { categoryId: mongoose.Types.ObjectId }) =>
      entry.categoryId.toString() === input.itemCategoryId,
  );

  if (!item) {
    throw new AppError("Waste item not found in this request", 404);
  }

  const actualWeightKg = item.actualWeightKg;
  if (typeof actualWeightKg !== "number") {
    throw new AppError("Item has no recorded actual weight", 400);
  }

  const sumWeight = input.recyclableWeightKg + input.nonRecyclableWeightKg;
  if (Math.abs(sumWeight - actualWeightKg) > 0.001) {
    throw new AppError(
      `Recyclable (${input.recyclableWeightKg} kg) + Non-recyclable (${input.nonRecyclableWeightKg} kg) must equal actual weight (${actualWeightKg} kg)`,
      400,
    );
  }

  let resolvedCenterId: mongoose.Types.ObjectId | null = null;
  if (input.recyclingCenterId && input.recyclingCenterId.trim()) {
    if (!mongoose.Types.ObjectId.isValid(input.recyclingCenterId)) {
      throw new AppError("Invalid recycling center ID", 400);
    }

    const center = await RecyclingCenter.findOne({
      _id: input.recyclingCenterId,
      isActive: true,
    });
    if (!center) {
      throw new AppError("Selected recycling center was not found or is inactive", 400);
    }
    resolvedCenterId = center._id;
  }

  item.recycling = {
    recyclableWeightKg: input.recyclableWeightKg,
    nonRecyclableWeightKg: input.nonRecyclableWeightKg,
    recyclingCenterId: resolvedCenterId,
    processingNotes: input.processingNotes?.trim() ?? "",
    processingStatus: "PROCESSED",
  };

  request.markModified("items");
  await request.save();

  return loadEnrichedRequestById(request._id.toString());
}

export async function completeCollectionRequest(
  user: AuthenticatedUser,
  id: string,
) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError("Invalid request ID", 400);
  }

  const request = await CollectionRequest.findById(id);
  if (!request) {
    throw new AppError("Collection request not found", 404);
  }

  if (request.operatorId !== user.id) {
    throw new AppError("Forbidden: This request is not assigned to you", 403);
  }

  if (request.requestStatus !== "PAID") {
    throw new AppError(
      `Only PAID requests can be marked completed (current: ${request.requestStatus})`,
      400,
    );
  }

  const allProcessed = request.items.every(
    (entry: { recycling?: { processingStatus?: string } }) =>
      entry.recycling?.processingStatus === "PROCESSED",
  );

  if (!allProcessed) {
    throw new AppError(
      "All waste items must be processed before marking the request as completed",
      400,
    );
  }

  request.requestStatus = "COMPLETED";
  await request.save();

  const db = getDb();
  const admins = await db
    .collection<BetterAuthUserDoc>("user")
    .find({ role: "ADMIN", isActive: { $ne: false } })
    .toArray();

  await Promise.all([
    createNotification({
      userId: request.customerId,
      title: "Recycling Completed",
      message: `Your pickup request ${request.requestNumber} has been fully sorted and processed.`,
      type: "RECYCLING",
      requestId: request._id,
    }),
    ...admins.map((admin) =>
      createNotification({
        userId: resolveUserId(admin),
        title: "Request Completed",
        message: `Request ${request.requestNumber} has been processed and completed.`,
        type: "RECYCLING",
        requestId: request._id,
      }),
    ),
  ]);

  return loadEnrichedRequestById(request._id.toString());
}
