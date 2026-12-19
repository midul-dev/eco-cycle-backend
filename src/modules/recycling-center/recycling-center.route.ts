import { Router } from "express";
import { requireRole, verifyJWT } from "../../middlewares/auth.middleware.js";
import {
  createCenter,
  deleteCenter,
  getActiveCenters,
  getAllCenters,
  updateCenter,
} from "./recycling-center.controller.js";

const router = Router();

router.get("/", verifyJWT, requireRole("OPERATOR", "ADMIN"), getActiveCenters);
router.get("/all", verifyJWT, requireRole("ADMIN"), getAllCenters);
router.post("/", verifyJWT, requireRole("ADMIN"), createCenter);
router.patch("/:id", verifyJWT, requireRole("ADMIN"), updateCenter);
router.delete("/:id", verifyJWT, requireRole("ADMIN"), deleteCenter);

export default router;
