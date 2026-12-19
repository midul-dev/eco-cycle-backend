import mongoose, { Schema, type InferSchemaType } from "mongoose";

const wasteCategorySchema = new Schema(
  {
    name: { type: String, required: true, unique: true, trim: true },
    description: { type: String, required: true, trim: true },
    examples: { type: [String], default: [] },
    image: { type: String, required: true, trim: true },
    pricePerKg: { type: Number, required: true, min: 0 },
    isActive: { type: Boolean, default: true },
  },
  {
    timestamps: true,
    collection: "waste_categories",
  },
);

export type WasteCategoryDoc = InferSchemaType<typeof wasteCategorySchema>;

export const WasteCategory =
  mongoose.models.WasteCategory ||
  mongoose.model("WasteCategory", wasteCategorySchema);
