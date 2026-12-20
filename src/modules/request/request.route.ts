import { Router } from "express";
import { requireRole, verifyJWT } from "../../middlewares/auth.middleware.js";
import {
  approveRequest,
  cancelRequest,
  createRequest,
  getRequestById,
  getRequests,
  reassignRequest,
  rejectRequest,
} from "./request.controller.js";

const router = Router();

router.use(verifyJWT);

router.post("/", requireRole("CUSTOMER"), createRequest);
router.get("/", getRequests);
router.get("/:id", getRequestById);
router.patch("/:id/cancel", requireRole("CUSTOMER", "ADMIN"), cancelRequest);
router.patch("/:id/approve", requireRole("ADMIN"), approveRequest);
router.patch("/:id/reject", requireRole("ADMIN"), rejectRequest);
router.patch("/:id/reassign", requireRole("ADMIN"), reassignRequest);

export default router;
