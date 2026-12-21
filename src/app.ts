import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import { env } from "./config/env.js";
import { verifyJWT } from "./middlewares/auth.middleware.js";
import { errorMiddleware } from "./middlewares/error.middleware.js";
import uploadRoutes from "./modules/upload/upload.route.js";
import categoryRoutes from "./modules/category/category.route.js";
import areaRoutes from "./modules/area/area.route.js";
import recyclingCenterRoutes from "./modules/recycling-center/recycling-center.route.js";
import operatorRoutes from "./modules/operator/operator.route.js";
import profileRoutes from "./modules/profile/profile.route.js";
import requestRoutes from "./modules/request/request.route.js";
import notificationRoutes from "./modules/notification/notification.route.js";
import paymentRoutes from "./modules/payment/payment.route.js";
import { handleStripeWebhook } from "./modules/payment/payment.controller.js";
import analyticsRoutes from "./modules/analytics/analytics.route.js";
import aiRoutes from "./modules/ai/ai.route.js";
import { connectDB } from "./config/db.js";

const app = express();

app.use(
  cors({
    origin: env.FRONTEND_URL,
    credentials: true,
  }),
);

// Ensure MongoDB is connected on serverless invocations (Vercel skips server.ts)
app.use(async (req: Request, _res: Response, next: NextFunction) => {
  if (req.path === "/api/v1/health") {
    next();
    return;
  }
  try {
    await connectDB();
    next();
  } catch (error) {
    next(error);
  }
});

// Stripe webhook MUST receive raw JSON body before express.json()
app.post(
  "/api/v1/payments/webhook",
  express.raw({ type: "application/json" }),
  handleStripeWebhook,
);

app.use(express.json());

app.get("/api/v1/health", (_req: Request, res: Response) => {
  res.status(200).json({
    success: true,
    message: "Eco Cycle API is running",
    data: { status: "ok" },
  });
});

app.get("/api/v1/auth/me", verifyJWT, (req: Request, res: Response) => {
  res.status(200).json({
    success: true,
    message: "Authenticated user fetched",
    data: req.user,
  });
});

app.use("/api/v1/uploads", uploadRoutes);
app.use("/api/v1/categories", categoryRoutes);
app.use("/api/v1/areas", areaRoutes);
app.use("/api/v1/recycling-centers", recyclingCenterRoutes);
app.use("/api/v1/operators", operatorRoutes);
app.use("/api/v1/profile", profileRoutes);
app.use("/api/v1/requests", requestRoutes);
app.use("/api/v1/notifications", notificationRoutes);
app.use("/api/v1/payments", paymentRoutes);
app.use("/api/v1/analytics", analyticsRoutes);
app.use("/api/v1/ai", aiRoutes);

app.use((_req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    message: "Route not found",
    data: null,
  });
});

app.use(errorMiddleware);

export default app;
