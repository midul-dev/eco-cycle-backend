import { Router } from "express";
import { requireRole, verifyJWT } from "../../middlewares/auth.middleware.js";
import {
  createOperator,
  deleteOperator,
  getOperators,
  updateOperator,
} from "./operator.controller.js";

const router = Router();

router.use(verifyJWT, requireRole("ADMIN"));

router.get("/", getOperators);
router.post("/", createOperator);
router.patch("/:id", updateOperator);
router.delete("/:id", deleteOperator);

export default router;
