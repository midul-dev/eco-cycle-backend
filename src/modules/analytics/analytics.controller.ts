import type { Request, Response, NextFunction } from "express";
import { AppError } from "../../middlewares/error.middleware.js";
import {
  getAdminAnalytics,
  getCustomerAnalytics,
  getOperatorAnalytics,
} from "./analytics.service.js";

export async function customerAnalytics(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401);
    }

    const data = await getCustomerAnalytics(req.user.id);
    res.status(200).json({
      success: true,
      message: "Customer analytics fetched successfully",
      data,
    });
  } catch (error) {
    next(error);
  }
}

export async function operatorAnalytics(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401);
    }

    const data = await getOperatorAnalytics(req.user.id);
    res.status(200).json({
      success: true,
      message: "Operator analytics fetched successfully",
      data,
    });
  } catch (error) {
    next(error);
  }
}

export async function adminAnalytics(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const data = await getAdminAnalytics();
    res.status(200).json({
      success: true,
      message: "Admin analytics fetched successfully",
      data,
    });
  } catch (error) {
    next(error);
  }
}
