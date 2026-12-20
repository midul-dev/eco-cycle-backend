import { Router, type Request, type Response, type NextFunction } from "express";
import { chatWithEcoAssistant } from "./ai.controller.js";

const router = Router();

const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 20;

const requestCounts = new Map<string, { count: number; resetAt: number }>();

function aiRateLimiter(req: Request, res: Response, next: NextFunction): void {
  const now = Date.now();
  const key = req.ip ?? "unknown";

  // Keep map bounded if many distinct IPs connect
  if (requestCounts.size > 1000) {
    for (const [ip, entry] of requestCounts) {
      if (entry.resetAt <= now) requestCounts.delete(ip);
    }
  }

  const current = requestCounts.get(key);
  if (!current || current.resetAt <= now) {
    requestCounts.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    next();
    return;
  }

  if (current.count >= RATE_LIMIT_MAX_REQUESTS) {
    res.status(429).json({
      success: false,
      message: "Too many messages sent. Please wait a minute and try again.",
      data: null,
    });
    return;
  }

  current.count += 1;
  next();
}

router.post("/chat", aiRateLimiter, chatWithEcoAssistant);

export default router;
