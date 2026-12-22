import { Router } from "express";
import {
  getReferrals,
  getReferralFunnel,
  getReferral,
  createReferral,
  updateReferral,
} from "./referrals.controller.js";
import { authenticate } from "../../middleware/auth.js";
import { role } from "../../middleware/role.js";
import { escalateOverdueReferrals } from "../../utils/referralEscalation.js";

const router = Router();
router.use(authenticate);

// Registered before "/:id" so "funnel" is not read as a referral id
router.get("/funnel", getReferralFunnel);
router.post(
  "/escalate",
  role("DISTRICT_OFFICER", "ADMIN", "SUPER_ADMIN"),
  async (req, res, next) => {
    try {
      const escalated = await escalateOverdueReferrals();
      res.json({ success: true, data: { escalated } });
    } catch (err) {
      next(err);
    }
  },
);

router.get("/", getReferrals);
router.get("/:id", getReferral);
router.post("/", createReferral);
router.patch(
  "/:id",
  role("NURSE", "DISTRICT_OFFICER", "ADMIN", "SUPER_ADMIN"),
  updateReferral,
);

export default router;
