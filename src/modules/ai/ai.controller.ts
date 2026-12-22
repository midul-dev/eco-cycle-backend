import type { Request, Response, NextFunction } from "express";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { env } from "../../config/env.js";
import { AppError } from "../../middlewares/error.middleware.js";

const chatMessageSchema = z.object({
  role: z.enum(["user", "model"]),
  text: z.string().trim().min(1, "Message text is required").max(2000),
});

const chatRequestSchema = z.object({
  messages: z.array(chatMessageSchema).min(1, "At least one message is required").max(30),
});

const SYSTEM_INSTRUCTION = `You are the Eco Cycle Recycling Assistant, a helpful, concise, and practical guide for the Eco Cycle Smart Waste Collection & Recycling Platform.

Your responsibilities:
- Explain common waste categories (plastic, paper, glass, metal, organic, e-waste, etc.) and how to prepare them for recycling.
- Share actionable recycling steps and waste reduction tips.
- Explain Eco Cycle's 5-step workflow: (1) Customer submits pickup request -> (2) Admin approves and assigns an operator -> (3) Operator schedules, collects, and weighs items -> (4) Customer pays the weight-verified final fee via Stripe -> (5) Operator sorts recyclable vs non-recyclable waste at a recycling center and marks the request completed.

Strict truthfulness rules:
- NEVER invent, guess, or fabricate any user's personal collection requests, pickup dates, payment receipts, transaction IDs, user counts, or platform-wide statistics.
- If asked about a specific request, payment, or account status, explain clearly that you do not have access to private account records and direct the user to check their Eco Cycle dashboard.
- Keep answers clear, well-structured, and concise.`;

const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
const GEMINI_TIMEOUT_MS = 15_000;

export async function chatWithEcoAssistant(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    const parsed = chatRequestSchema.parse(req.body);

    const response = await Promise.race([
      ai.models.generateContent({
        model: "gemini-3.5-flash-lite",
        contents: parsed.messages.map((message) => ({
          role: message.role,
          parts: [{ text: message.text }],
        })),
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
        },
      }),
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(
          () => reject(new Error("Gemini request timed out")),
          GEMINI_TIMEOUT_MS,
        );
      }),
    ]);

    const reply = response.text?.trim();
    if (!reply) {
      throw new AppError("Assistant returned an empty response. Please try again.", 502);
    }

    res.status(200).json({
      success: true,
      message: "Assistant response generated",
      data: { reply },
    });
  } catch (error) {
    if (error instanceof AppError || error instanceof z.ZodError) {
      next(error);
      return;
    }

    console.error("Gemini AI error:", error instanceof Error ? error.message : error);
    res.status(502).json({
      success: false,
      message: "Recycling assistant is temporarily unavailable. Please try again shortly.",
      data: null,
    });
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}
