import { Router } from "express";
import { requireRole, verifyJWT } from "../../middlewares/auth.middleware.js";
import {
  approveRequest,
  cancelRequest,
  collectRequest,
  completeRequest,
  createRequest,
  getRequestById,
  getRequests,
  reassignRequest,
  recordRecycling,
  rejectRequest,
  scheduleRequest,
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
router.patch("/:id/schedule", requireRole("OPERATOR"), scheduleRequest);
router.patch("/:id/collect", requireRole("OPERATOR"), collectRequest);
router.patch("/:id/recycling", requireRole("OPERATOR"), recordRecycling);
router.patch("/:id/complete", requireRole("OPERATOR"), completeRequest);

export default router;
