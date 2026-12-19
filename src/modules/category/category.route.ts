import { Router } from "express";
import { requireRole, verifyJWT } from "../../middlewares/auth.middleware.js";
import {
  createCategory,
  deleteCategory,
  getActiveCategories,
  getAllCategories,
  updateCategory,
} from "./category.controller.js";

const router = Router();

router.get("/", getActiveCategories);
router.get("/all", verifyJWT, requireRole("ADMIN"), getAllCategories);
router.post("/", verifyJWT, requireRole("ADMIN"), createCategory);
router.patch("/:id", verifyJWT, requireRole("ADMIN"), updateCategory);
router.delete("/:id", verifyJWT, requireRole("ADMIN"), deleteCategory);

export default router;
