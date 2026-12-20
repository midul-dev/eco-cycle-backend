import { Router } from "express";
import { verifyJWT } from "../../middlewares/auth.middleware.js";
import { getProfile, updateProfile } from "./profile.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getProfile);
router.patch("/", updateProfile);

export default router;
