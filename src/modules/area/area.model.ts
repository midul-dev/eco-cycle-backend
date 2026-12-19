import mongoose, { Schema, type InferSchemaType } from "mongoose";

const serviceAreaSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    city: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: "" },
    isActive: { type: Boolean, default: true },
  },
  {
    timestamps: true,
    collection: "service_areas",
  },
);

export type ServiceAreaDoc = InferSchemaType<typeof serviceAreaSchema>;

export const ServiceArea =
  mongoose.models.ServiceArea ||
  mongoose.model("ServiceArea", serviceAreaSchema);
