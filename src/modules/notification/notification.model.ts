import mongoose, { Schema, type InferSchemaType } from "mongoose";

export const NOTIFICATION_TYPES = [
  "REQUEST",
  "STATUS",
  "PAYMENT",
  "RECYCLING",
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

const notificationSchema = new Schema(
  {
    userId: { type: String, required: true, index: true },
    title: { type: String, required: true, trim: true },
    message: { type: String, required: true, trim: true },
    type: {
      type: String,
      enum: NOTIFICATION_TYPES,
      required: true,
    },
    requestId: {
      type: Schema.Types.ObjectId,
      ref: "CollectionRequest",
      default: null,
    },
    isRead: { type: Boolean, default: false, index: true },
  },
  {
    timestamps: true,
    collection: "notifications",
  },
);

export type NotificationDoc = InferSchemaType<typeof notificationSchema>;

export const Notification =
  mongoose.models.Notification ||
  mongoose.model("Notification", notificationSchema);
