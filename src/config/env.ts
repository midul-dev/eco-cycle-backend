import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(5000),
  MONGODB_URI: z.string().min(1, "MONGODB_URI is required"),
  FRONTEND_URL: z.url("FRONTEND_URL must be a valid URL"),
  BETTER_AUTH_URL: z.url("BETTER_AUTH_URL must be a valid URL"),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid backend environment variables:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const stripTrailingSlash = (url: string): string => url.replace(/\/+$/, "");

export const env = {
  ...parsed.data,
  FRONTEND_URL: stripTrailingSlash(parsed.data.FRONTEND_URL),
  BETTER_AUTH_URL: stripTrailingSlash(parsed.data.BETTER_AUTH_URL),
};
