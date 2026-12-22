import prisma from "../config/db.js";

/**
 * Closed-loop referral escalation.
 *
 * A referral that nobody has acted on yet is the single most common way a
 * sick child is lost between the CHW and the facility. This job is what makes
 * "overdue" a real state instead of a colour nobody ever sees:
 *
 *   PENDING  --past its deadline-->  OVERDUE
 *
 * MISSED is deliberately NOT automatic. Writing a patient off as lost to
 * follow-up is a clinical decision that belongs to a person, not a timer.
 *
 * Deadline = dueBy when the CHW set one, otherwise an urgency-based window
 * (EMERGENCY 6h, URGENT 24h, ROUTINE 72h) counted from creation.
 */

export const URGENCY_WINDOW_HOURS = {
  EMERGENCY: 6,
  URGENT: 24,
  ROUTINE: 72,
};

/** Milliseconds each urgency is allowed before it counts as overdue. */
const urgencyWindowMs = (urgency) =>
  (URGENCY_WINDOW_HOURS[urgency] ?? URGENCY_WINDOW_HOURS.ROUTINE) *
  60 *
  60 *
  1000;

/**
 * Promote every PENDING referral past its deadline to OVERDUE.
 * @returns {Promise<number>} how many referrals were escalated
 */
export async function escalateOverdueReferrals(now = new Date()) {
  // 1. Explicit deadlines set by the CHW
  const withDueBy = await prisma.referral.updateMany({
    where: { status: "PENDING", dueBy: { lt: now } },
    data: { status: "OVERDUE", updatedAt: now },
  });

  // 2. No deadline set — fall back to the urgency window
  const byUrgency = await Promise.all(
    Object.keys(URGENCY_WINDOW_HOURS).map((urgency) =>
      prisma.referral.updateMany({
        where: {
          status: "PENDING",
          dueBy: null,
          urgency,
          createdAt: { lt: new Date(now.getTime() - urgencyWindowMs(urgency)) },
        },
        data: { status: "OVERDUE", updatedAt: now },
      }),
    ),
  );

  const total =
    withDueBy.count + byUrgency.reduce((sum, r) => sum + r.count, 0);

  if (total > 0) {
    console.log(`[escalation] ${total} referral(s) moved PENDING → OVERDUE`);
  }
  return total;
}

/**
 * One referral's deadline, resolved the same way the job resolves it —
 * used by the funnel endpoint so the UI and the job never disagree.
 */
export function referralDeadline(referral) {
  if (referral.dueBy) return new Date(referral.dueBy);
  const window = urgencyWindowMs(referral.urgency);
  return new Date(new Date(referral.createdAt).getTime() + window);
}

/**
 * Start the background job. Returns a stop function.
 * Runs once immediately so a freshly booted server is never stale.
 */
export function startEscalationJob({ intervalMs = 15 * 60 * 1000 } = {}) {
  const tick = async () => {
    try {
      await escalateOverdueReferrals();
    } catch (err) {
      console.error("[escalation] run failed:", err.message);
    }
  };

  tick();
  const handle = setInterval(tick, intervalMs);
  // Never hold the process open just for this timer
  if (typeof handle.unref === "function") handle.unref();

  return () => clearInterval(handle);
}
