import { Router } from "express";
import { requireRole, verifyJWT } from "../../middlewares/auth.middleware.js";
import {
  createArea,
  deleteArea,
  getActiveAreas,
  getAllAreas,
  updateArea,
} from "./area.controller.js";

const router = Router();

router.get("/", getActiveAreas);
router.get("/all", verifyJWT, requireRole("ADMIN"), getAllAreas);
router.post("/", verifyJWT, requireRole("ADMIN"), createArea);
router.patch("/:id", verifyJWT, requireRole("ADMIN"), updateArea);
router.delete("/:id", verifyJWT, requireRole("ADMIN"), deleteArea);

export default router;
