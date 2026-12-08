import { Router } from "express";
import { getHealth } from "../controllers/health.controller";

export const healthRouter = Router();

// Liveness: "is the process up?" Touches no dependencies, so uptime monitors and the
// platform's health check can poll it often without keeping a serverless database awake.
healthRouter.get("/live", (_req, res) => {
  res.status(200).json({ status: "ok" });
});

// Readiness: "can it serve traffic?" Checks Postgres and Redis.
healthRouter.get("/", getHealth);
