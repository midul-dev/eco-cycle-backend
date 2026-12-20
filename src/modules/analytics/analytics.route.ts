import { Router } from "express";
import { requireRole, verifyJWT } from "../../middlewares/auth.middleware.js";
import {
  adminAnalytics,
  customerAnalytics,
  operatorAnalytics,
} from "./analytics.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/customer", requireRole("CUSTOMER"), customerAnalytics);
router.get("/operator", requireRole("OPERATOR"), operatorAnalytics);
router.get("/admin", requireRole("ADMIN"), adminAnalytics);

export default router;
