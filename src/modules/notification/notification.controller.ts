import type { Request, Response, NextFunction } from "express";
import mongoose from "mongoose";
import { AppError } from "../../middlewares/error.middleware.js";
import { Notification, type NotificationType } from "./notification.model.js";

export interface CreateNotificationInput {
  userId: string;
  title: string;
  message: string;
  type: NotificationType;
  requestId?: mongoose.Types.ObjectId | string | null;
}

export async function createNotification(input: CreateNotificationInput) {
  try {
    return await Notification.create({
      userId: input.userId,
      title: input.title,
      message: input.message,
      type: input.type,
      requestId: input.requestId ?? null,
      isRead: false,
    });
  } catch (error) {
    console.error("Failed to create notification:", error instanceof Error ? error.message : error);
    return null;
  }
}

export async function getMyNotifications(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401);
    }

    const [notifications, unreadCount] = await Promise.all([
      Notification.find({ userId: req.user.id })
        .sort({ createdAt: -1 })
        .limit(50),
      Notification.countDocuments({ userId: req.user.id, isRead: false }),
    ]);

    res.status(200).json({
      success: true,
      message: "Notifications fetched successfully",
      data: {
        notifications,
        unreadCount,
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function markNotificationRead(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401);
    }

    const id = req.params.id;
    if (typeof id !== "string" || !mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError("Invalid notification ID", 400);
    }

    const notification = await Notification.findById(id);
    if (!notification) {
      throw new AppError("Notification not found", 404);
    }

    if (notification.userId !== req.user.id) {
      throw new AppError("Forbidden: You can only update your own notifications", 403);
    }

    if (!notification.isRead) {
      notification.isRead = true;
      await notification.save();
    }

    const unreadCount = await Notification.countDocuments({
      userId: req.user.id,
      isRead: false,
    });

    res.status(200).json({
      success: true,
      message: "Notification marked as read",
      data: {
        notification,
        unreadCount,
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function markAllNotificationsRead(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401);
    }

    await Notification.updateMany(
      { userId: req.user.id, isRead: false },
      { $set: { isRead: true } },
    );

    res.status(200).json({
      success: true,
      message: "All notifications marked as read",
      data: { unreadCount: 0 },
    });
  } catch (error) {
    next(error);
  }
}
