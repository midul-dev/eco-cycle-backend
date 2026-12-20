import { Router } from "express";
import { requireRole, verifyJWT } from "../../middlewares/auth.middleware.js";
import {
  cancelRequest,
  createRequest,
  getRequestById,
  getRequests,
} from "./request.controller.js";

const router = Router();

router.use(verifyJWT);

router.post("/", requireRole("CUSTOMER"), createRequest);
router.get("/", getRequests);
router.get("/:id", getRequestById);
router.patch("/:id/cancel", requireRole("CUSTOMER", "ADMIN"), cancelRequest);

export default router;
