import express, { type Request, type Response } from "express";
import cors from "cors";
import { env } from "./config/env.js";
import { verifyJWT } from "./middlewares/auth.middleware.js";
import { errorMiddleware } from "./middlewares/error.middleware.js";

const app = express();

app.use(
  cors({
    origin: env.FRONTEND_URL,
    credentials: true,
  }),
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

app.use((_req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    message: "Route not found",
    data: null,
  });
});

app.use(errorMiddleware);

export default app;
