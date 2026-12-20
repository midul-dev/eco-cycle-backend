import { Router } from "express";
import { chatWithEcoAssistant } from "./ai.controller.js";

const router = Router();

router.post("/chat", chatWithEcoAssistant);

export default router;
