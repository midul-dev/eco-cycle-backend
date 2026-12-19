import mongoose, { Schema, type InferSchemaType } from "mongoose";

const recyclingCenterSchema = new Schema(
  {
    name: { type: String, required: true, unique: true, trim: true },
    address: { type: String, required: true, trim: true },
    city: { type: String, required: true, trim: true },
    phone: { type: String, trim: true, default: "" },
    isActive: { type: Boolean, default: true },
  },
  {
    timestamps: true,
    collection: "recycling_centers",
  },
);

export type RecyclingCenterDoc = InferSchemaType<typeof recyclingCenterSchema>;

export const RecyclingCenter =
  mongoose.models.RecyclingCenter ||
  mongoose.model("RecyclingCenter", recyclingCenterSchema);
