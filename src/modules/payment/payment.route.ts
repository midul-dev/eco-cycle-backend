import { Router } from "express";
import { requireRole, verifyJWT } from "../../middlewares/auth.middleware.js";
import {
  checkoutPayment,
  getMyPayments,
  verifyPayment,
} from "./payment.controller.js";

const router = Router();

router.use(verifyJWT, requireRole("CUSTOMER"));

router.post("/checkout", checkoutPayment);
router.get("/verify/:sessionId", verifyPayment);
router.get("/my", getMyPayments);

export default router;
