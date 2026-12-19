import { Router } from "express";
import { verifyJWT } from "../../middlewares/auth.middleware.js";
import { uploadImageMiddleware } from "../../middlewares/upload.middleware.js";
import { uploadImage } from "./upload.controller.js";

const router = Router();

router.post("/image", verifyJWT, uploadImageMiddleware.single("image"), uploadImage);

export default router;
