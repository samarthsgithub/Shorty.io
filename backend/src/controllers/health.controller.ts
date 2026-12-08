import type { Request, Response } from "express";
import { prisma } from "../lib/prisma";
import { cacheHealth } from "../lib/linkCache";

export async function getHealth(req: Request, res: Response): Promise<void> {
  const cache = await cacheHealth();
  try {
    await prisma.$queryRaw`SELECT 1`;
    // Redis down = degraded but still serving (falls back to the DB), so still 200.
    res.status(200).json({ status: cache === "down" ? "degraded" : "ok", db: "up", cache });
  } catch {
    res.status(503).json({ status: "error", db: "down", cache });
  }
}
