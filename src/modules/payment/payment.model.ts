import mongoose, { Schema, type InferSchemaType } from "mongoose";

export const TRANSACTION_STATUSES = ["PENDING", "PAID", "FAILED"] as const;
export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];

const paymentSchema = new Schema(
  {
    requestId: {
      type: Schema.Types.ObjectId,
      ref: "CollectionRequest",
      required: true,
      index: true,
    },
    requestNumber: { type: String, required: true, trim: true },
    customerId: { type: String, required: true, index: true },
    stripeSessionId: { type: String, required: true, unique: true, trim: true },
    stripePaymentIntentId: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
    },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: "usd", lowercase: true, trim: true },
    paymentMethod: { type: String, default: "stripe", trim: true },
    status: {
      type: String,
      enum: TRANSACTION_STATUSES,
      default: "PENDING",
      index: true,
    },
    paidAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    collection: "payments",
  },
);

export type PaymentDoc = InferSchemaType<typeof paymentSchema>;

export const Payment =
  mongoose.models.Payment || mongoose.model("Payment", paymentSchema);
