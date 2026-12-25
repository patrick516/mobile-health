import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import { errorHandler } from "./middleware/errorHandler.js";

// Route imports
import authRoutes from "./api/auth/auth.routes.js";
import geographyRoutes from "./api/geography/geography.routes.js";
import householdsRoutes from "./api/households/households.routes.js";
import membersRoutes from "./api/members/members.routes.js";
import visitsRoutes from "./api/visits/visits.routes.js";
import referralsRoutes from "./api/referrals/referrals.routes.js";
import immunisationsRoutes from "./api/immunisations/immunisations.routes.js";
import drugsRoutes from "./api/drugs/drugs.routes.js";
import syncRoutes from "./api/sync/sync.routes.js";
import mapRoutes from "./api/map/map.routes.js";
import analyticsRoutes from "./api/analytics/analytics.routes.js";
import adminRoutes from "./api/admin/admin.routes.js";
import exportRoutes from "./api/export/export.routes.js";
import reportsRoutes from "./api/reports/reports.routes.js";
import ancRoutes from "./api/anc/anc.routes.js";
import pharmacyRoutes from "./api/pharmacy/pharmacy.routes.js";
import shopRoutes from "./api/shop/shop.routes.js";
import pncRoutes from "./api/pnc/pnc.routes.js";
import tbRoutes from "./api/tb/tb.routes.js";
import fpRoutes from "./api/fp/fp.routes.js";
import feedbackRoutes from "./api/feedback/feedback.routes.js";
import aiRoutes from "./api/ai/ai.routes.js";

const app = express();

// Render's proxy sets X-Forwarded-For; without this, rate-limiters key EVERY
// user by the proxy IP (shared bucket) and log ERR_ERL_UNEXPECTED_X_FORWARDED_FOR.
app.set("trust proxy", 1);

//  MIDDLEWARE
// No ETags / no caching: a 304 has no body and breaks the mobile client.
app.set("etag", false);
app.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
app.use(helmet());
app.use(
  cors({
    origin: process.env.CLIENT_URL || "*",
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    allowedHeaders: ["Content-Type", "Authorization"],
  }),
);
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(morgan(process.env.NODE_ENV === "production" ? "combined" : "dev"));

//  HEALTH CHECK
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

//  ROOT — probes hit "/" too; answer 200 instead of falling into the 404
app.get("/", (req, res) => {
  res.json({ status: "ok", service: "mobilehealth-api" });
});

//  ROUTES
app.use("/api/auth", authRoutes);
app.use("/api/geography", geographyRoutes);
app.use("/api/households", householdsRoutes);
app.use("/api/members", membersRoutes);
app.use("/api/visits", visitsRoutes);
app.use("/api/referrals", referralsRoutes);
app.use("/api/immunisations", immunisationsRoutes);
app.use("/api/drugs", drugsRoutes);
app.use("/api/sync", syncRoutes);
app.use("/api/map", mapRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/export", exportRoutes);
app.use("/api/reports", reportsRoutes);
app.use("/api/anc", ancRoutes);
app.use("/api/pharmacy", pharmacyRoutes);
app.use("/api/shop", shopRoutes);
app.use("/api/pnc", pncRoutes);
app.use("/api/tb", tbRoutes);
app.use("/api/fp", fpRoutes);
app.use("/api/feedback", feedbackRoutes);
app.use("/api/ai", aiRoutes);

//  404
app.use((req, res) => {
  res.status(404).json({ success: false, message: "Route not found" });
});

//  ERROR HANDLER
app.use(errorHandler);

export default app;
