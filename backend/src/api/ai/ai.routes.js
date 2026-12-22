import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { explain } from "./ai.controller.js";
import { authenticate } from "../../middleware/auth.js";

const router = Router();

// Explanations are read-only and cheap for the protocol path, but the
// optional LLM call costs money — cap it per IP so a stuck client cannot
// run up the bill.
const explainLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many explanation requests. Please try again in 15 minutes.",
  },
});

router.use(authenticate);
router.post("/explain", explainLimiter, explain);

export default router;
