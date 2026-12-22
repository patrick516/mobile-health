import "dotenv/config";
console.log("DEBUG PORTAL_LINK:", process.env.PORTAL_LINK);
import http from "http";
import app from "./app.js";
import { startEscalationJob } from "./utils/referralEscalation.js";

const PORT = process.env.PORT || 5000;

const server = http.createServer(app);

server.listen(PORT, () => {
  console.log(` MobileHealth API running on port ${PORT}`);
  console.log(`Environment: ${process.env.NODE_ENV}`);
  console.log(` Health check: http://localhost:${PORT}/api/health`);

  // Closed-loop referral tracing: anything still PENDING past its deadline
  // becomes OVERDUE so it shows up in the CHW queue and the DHO funnel.
  if (process.env.DISABLE_ESCALATION_JOB !== "true") {
    startEscalationJob({
      intervalMs: Number(process.env.ESCALATION_INTERVAL_MS) || 15 * 60 * 1000,
    });
    console.log(" Referral escalation job started");
  }
});

server.on("error", (err) => {
  console.error("Server error:", err);
  process.exit(1);
});

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled rejection:", reason);
  process.exit(1);
});
