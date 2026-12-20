import mongoose, { Schema, type InferSchemaType } from "mongoose";

export const REQUEST_STATUSES = [
  "REQUESTED",
  "APPROVED",
  "REJECTED",
  "SCHEDULED",
  "COLLECTED",
  "AWAITING_PAYMENT",
  "PAID",
  "COMPLETED",
  "CANCELLED",
] as const;

export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const PAYMENT_STATUSES = ["UNPAID", "PENDING", "PAID", "FAILED"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PROCESSING_STATUSES = ["PENDING", "PROCESSED"] as const;
export type ProcessingStatus = (typeof PROCESSING_STATUSES)[number];

const recyclingSubSchema = new Schema(
  {
    recyclableWeightKg: { type: Number, default: 0, min: 0 },
    nonRecyclableWeightKg: { type: Number, default: 0, min: 0 },
    recyclingCenterId: {
      type: Schema.Types.ObjectId,
      ref: "RecyclingCenter",
      default: null,
    },
    processingNotes: { type: String, trim: true, default: "" },
    processingStatus: {
      type: String,
      enum: PROCESSING_STATUSES,
      default: "PENDING",
    },
  },
  { _id: false },
);

const requestItemSchema = new Schema(
  {
    categoryId: {
      type: Schema.Types.ObjectId,
      ref: "WasteCategory",
      required: true,
    },
    categoryName: { type: String, required: true, trim: true },
    unitPrice: { type: Number, required: true, min: 0 },
    estimatedWeightKg: { type: Number, required: true, min: 0.1 },
    actualWeightKg: { type: Number, default: null, min: 0 },
    description: { type: String, trim: true, default: "" },
    wasteImage: { type: String, trim: true, default: "" },
    recycling: { type: recyclingSubSchema, default: () => ({}) },
  },
  { _id: false },
);

const collectionRequestSchema = new Schema(
  {
    requestNumber: { type: String, required: true, unique: true, trim: true },
    customerId: { type: String, required: true, index: true },
    operatorId: { type: String, default: null, index: true },
    serviceAreaId: {
      type: Schema.Types.ObjectId,
      ref: "ServiceArea",
      required: true,
    },
    pickupAddress: { type: String, required: true, trim: true },
    preferredDate: { type: Date, required: true },
    preferredTimeSlot: { type: String, required: true, trim: true },
    additionalInstructions: { type: String, trim: true, default: "" },
    items: {
      type: [requestItemSchema],
      required: true,
      validate: {
        validator: (value: unknown[]) => Array.isArray(value) && value.length >= 1,
        message: "At least one waste item is required",
      },
    },
    estimatedFee: { type: Number, required: true, min: 0 },
    finalFee: { type: Number, default: null, min: 0 },
    requestStatus: {
      type: String,
      enum: REQUEST_STATUSES,
      default: "REQUESTED",
      index: true,
    },
    paymentStatus: {
      type: String,
      enum: PAYMENT_STATUSES,
      default: "UNPAID",
      index: true,
    },
    rejectionReason: { type: String, trim: true, default: "" },
    scheduledDate: { type: Date, default: null },
    scheduledTimeSlot: { type: String, trim: true, default: "" },
    collectedAt: { type: Date, default: null },
    collectionProofImage: { type: String, trim: true, default: "" },
    collectionNotes: { type: String, trim: true, default: "" },
  },
  {
    timestamps: true,
    collection: "collection_requests",
  },
);

export type CollectionRequestDoc = InferSchemaType<typeof collectionRequestSchema>;

export const CollectionRequest =
  mongoose.models.CollectionRequest ||
  mongoose.model("CollectionRequest", collectionRequestSchema);
