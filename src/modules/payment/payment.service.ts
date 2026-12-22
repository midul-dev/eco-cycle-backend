import mongoose from "mongoose";
import type Stripe from "stripe";
import { env } from "../../config/env.js";
import stripe from "../../config/stripe.js";
import type { AuthenticatedUser } from "../../middlewares/auth.middleware.js";
import { AppError } from "../../middlewares/error.middleware.js";
import { createNotification } from "../notification/notification.controller.js";
import { CollectionRequest } from "../request/request.model.js";
import { Payment } from "./payment.model.js";

function extractPaymentIntentId(
  paymentIntent: string | Stripe.PaymentIntent | null | undefined,
): string | undefined {
  if (!paymentIntent) return undefined;
  if (typeof paymentIntent === "string") return paymentIntent;
  return paymentIntent.id;
}

export async function createCheckoutSession(
  user: AuthenticatedUser,
  requestId: string,
) {
  if (!mongoose.Types.ObjectId.isValid(requestId)) {
    throw new AppError("Invalid request ID", 400);
  }

  const request = await CollectionRequest.findById(requestId);
  if (!request) {
    throw new AppError("Collection request not found", 404);
  }

  if (request.customerId !== user.id) {
    throw new AppError("Forbidden: You can only pay for your own requests", 403);
  }

  if (request.requestStatus !== "AWAITING_PAYMENT") {
    throw new AppError(
      `Payment is only allowed when request status is AWAITING_PAYMENT (current: ${request.requestStatus})`,
      400,
    );
  }

  if (request.paymentStatus === "PAID") {
    throw new AppError("This request has already been paid", 409);
  }

  const existingPaid = await Payment.findOne({
    requestId: request._id,
    status: "PAID",
  });
  if (existingPaid) {
    throw new AppError("This request already has a completed payment", 409);
  }

  const finalFee = request.finalFee;
  if (typeof finalFee !== "number" || !Number.isFinite(finalFee) || finalFee <= 0) {
    throw new AppError("Final fee must be greater than 0 before checkout", 400);
  }

  const unitAmountCents = Math.round(finalFee * 100);
  if (unitAmountCents <= 0) {
    throw new AppError("Calculated payment amount is invalid", 400);
  }

  // Expire any previously open PENDING sessions for this request to prevent double payment
  const openPendingPayments = await Payment.find({
    requestId: request._id,
    status: "PENDING",
  });
  for (const oldPayment of openPendingPayments) {
    try {
      await stripe.checkout.sessions.expire(oldPayment.stripeSessionId);
    } catch {
      // Session may already be expired or completed; webhook/verify handles completed state
    }
    oldPayment.status = "FAILED";
    await oldPayment.save();
  }

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer_email: user.email,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: unitAmountCents,
          product_data: {
            name: `Eco Cycle Waste Collection — ${request.requestNumber}`,
            description: "Verified weight-based collection fee",
          },
        },
      },
    ],
    metadata: {
      requestId: request._id.toString(),
      requestNumber: request.requestNumber,
      customerId: user.id,
    },
    success_url: `${env.FRONTEND_URL}/dashboard/payments/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${env.FRONTEND_URL}/dashboard/payments/cancel?requestId=${request._id.toString()}`,
  });

  if (!session.url) {
    throw new AppError("Stripe did not return a checkout URL", 502);
  }

  await Payment.create({
    requestId: request._id,
    requestNumber: request.requestNumber,
    customerId: user.id,
    stripeSessionId: session.id,
    amount: Math.round(finalFee * 100) / 100,
    currency: "usd",
    paymentMethod: "stripe",
    status: "PENDING",
    paidAt: null,
  });

  request.paymentStatus = "PENDING";
  await request.save();

  return {
    url: session.url,
    sessionId: session.id,
  };
}

export async function markSessionPaymentPaid(session: Stripe.Checkout.Session) {
  const paymentIntentId = extractPaymentIntentId(session.payment_intent);
  const existingPayment = await Payment.findOne({ stripeSessionId: session.id });

  if (!existingPayment) {
    throw new AppError("Payment record not found for Stripe session", 404);
  }

  if (existingPayment.status === "PAID") {
    return existingPayment;
  }

  // Prevent a second Stripe session from marking the same request PAID twice
  const alreadyPaidForRequest = await Payment.findOne({
    requestId: existingPayment.requestId,
    status: "PAID",
    _id: { $ne: existingPayment._id },
  });
  if (alreadyPaidForRequest) {
    return alreadyPaidForRequest;
  }

  const updateSet: Record<string, unknown> = {
    status: "PAID",
    paidAt: new Date(),
  };
  if (paymentIntentId) {
    updateSet.stripePaymentIntentId = paymentIntentId;
  }

  const updatedPayment = await Payment.findOneAndUpdate(
    { _id: existingPayment._id, status: { $ne: "PAID" } },
    { $set: updateSet },
    { new: true },
  );

  // Another concurrent webhook/verify call already marked it PAID
  if (!updatedPayment) {
    return Payment.findById(existingPayment._id);
  }

  const request = await CollectionRequest.findById(updatedPayment.requestId);
  if (request) {
    request.paymentStatus = "PAID";
    // Never regress a COMPLETED request back to PAID
    if (request.requestStatus === "AWAITING_PAYMENT") {
      request.requestStatus = "PAID";
    }
    await request.save();

    await createNotification({
      userId: request.customerId,
      title: "Payment Confirmed",
      message: `Payment of $${updatedPayment.amount.toFixed(2)} for request ${request.requestNumber} has been confirmed.`,
      type: "PAYMENT",
      requestId: request._id,
    });
  }

  return updatedPayment;
}

export async function markSessionPaymentFailed(
  stripeSessionId?: string,
  paymentIntentId?: string,
) {
  const query: Record<string, unknown>[] = [];
  if (stripeSessionId) query.push({ stripeSessionId });
  if (paymentIntentId) query.push({ stripePaymentIntentId: paymentIntentId });
  if (query.length === 0) return;

  let payment = await Payment.findOne({ $or: query });

  // Checkout sessions do not carry a payment_intent ID at creation time.
  // Fall back to resolving the session from Stripe when payment_intent.payment_failed fires.
  if (!payment && paymentIntentId) {
    try {
      const sessions = await stripe.checkout.sessions.list({
        payment_intent: paymentIntentId,
        limit: 1,
      });
      const matchedSessionId = sessions.data[0]?.id;
      if (matchedSessionId) {
        payment = await Payment.findOne({ stripeSessionId: matchedSessionId });
      }
    } catch (error) {
      console.error("Failed to resolve Checkout session for failed PaymentIntent:", error);
    }
  }

  if (!payment || payment.status === "PAID") {
    return;
  }

  payment.status = "FAILED";
  if (paymentIntentId && !payment.stripePaymentIntentId) {
    payment.stripePaymentIntentId = paymentIntentId;
  }
  await payment.save();

  const request = await CollectionRequest.findById(payment.requestId);
  if (
    request &&
    request.paymentStatus !== "PAID" &&
    request.requestStatus === "AWAITING_PAYMENT"
  ) {
    request.paymentStatus = "FAILED";
    await request.save();
  }
}

export async function verifyStripeSessionPayment(
  user: AuthenticatedUser,
  sessionId: string,
) {
  const trimmedSessionId = sessionId.trim();
  if (!trimmedSessionId) {
    throw new AppError("Stripe session ID is required", 400);
  }

  const session = await stripe.checkout.sessions.retrieve(trimmedSessionId);
  const existingPayment = await Payment.findOne({ stripeSessionId: session.id });

  if (!existingPayment) {
    throw new AppError("Payment record not found", 404);
  }

  if (existingPayment.customerId !== user.id) {
    throw new AppError("Forbidden: You do not have access to this payment", 403);
  }

  let finalPayment = existingPayment;

  if (session.payment_status === "paid") {
    const marked = await markSessionPaymentPaid(session);
    if (marked) {
      finalPayment = marked;
    }
  } else if (session.status === "expired") {
    await markSessionPaymentFailed(session.id);
    const refreshed = await Payment.findById(existingPayment._id);
    if (refreshed) finalPayment = refreshed;
  }

  return {
    payment: finalPayment,
    stripePaymentStatus: session.payment_status,
    stripeSessionStatus: session.status,
  };
}

export async function listMyPayments(
  user: AuthenticatedUser,
  page: number,
  limit: number,
) {
  const skip = (page - 1) * limit;
  const filter = { customerId: user.id };

  const [items, total] = await Promise.all([
    Payment.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Payment.countDocuments(filter),
  ]);

  return {
    items,
    meta: {
      page,
      limit,
      total,
    },
  };
}
