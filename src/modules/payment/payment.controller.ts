import type { Request, Response, NextFunction } from "express";
import type Stripe from "stripe";
import { z } from "zod";
import { env } from "../../config/env.js";
import stripe from "../../config/stripe.js";
import { AppError } from "../../middlewares/error.middleware.js";
import {
  createCheckoutSession,
  listMyPayments,
  markSessionPaymentFailed,
  markSessionPaymentPaid,
  verifyStripeSessionPayment,
} from "./payment.service.js";

const checkoutSchema = z.object({
  requestId: z.string().trim().min(1, "Request ID is required"),
});

const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
});

export async function checkoutPayment(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401);
    }

    const parsed = checkoutSchema.parse(req.body);
    const result = await createCheckoutSession(req.user, parsed.requestId);

    res.status(200).json({
      success: true,
      message: "Stripe checkout session created",
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

export async function handleStripeWebhook(
  req: Request,
  res: Response,
): Promise<void> {
  const signature = req.headers["stripe-signature"];

  if (!signature || typeof signature !== "string") {
    res.status(400).json({
      success: false,
      message: "Missing Stripe signature header",
      data: null,
    });
    return;
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(
      req.body as Buffer,
      signature,
      env.STRIPE_WEBHOOK_SECRET,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid webhook signature";
    res.status(400).json({
      success: false,
      message: `Webhook signature verification failed: ${message}`,
      data: null,
    });
    return;
  }

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;
        if (session.payment_status === "paid") {
          await markSessionPaymentPaid(session);
        }
        break;
      }
      case "checkout.session.expired": {
        const session = event.data.object as Stripe.Checkout.Session;
        await markSessionPaymentFailed(session.id);
        break;
      }
      case "payment_intent.payment_failed": {
        const paymentIntent = event.data.object as Stripe.PaymentIntent;
        await markSessionPaymentFailed(undefined, paymentIntent.id);
        break;
      }
      default:
        break;
    }

    res.status(200).json({ received: true });
  } catch (error) {
    console.error("Stripe webhook processing error:", error);
    res.status(500).json({
      success: false,
      message: "Webhook processing failed",
      data: null,
    });
  }
}

export async function verifyPayment(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401);
    }

    const sessionId = req.params.sessionId;
    if (typeof sessionId !== "string" || !sessionId.trim()) {
      throw new AppError("Invalid session ID", 400);
    }

    const result = await verifyStripeSessionPayment(req.user, sessionId);

    res.status(200).json({
      success: true,
      message: "Payment verification complete",
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

export async function getMyPayments(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401);
    }

    const { page, limit } = paginationSchema.parse(req.query);
    const result = await listMyPayments(req.user, page, limit);

    res.status(200).json({
      success: true,
      message: "Payment history fetched successfully",
      data: result.items,
      meta: result.meta,
    });
  } catch (error) {
    next(error);
  }
}
