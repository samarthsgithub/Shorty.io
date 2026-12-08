import type { Request, Response } from "express";
import { AppError } from "../middleware/AppError";
import { prisma } from "../lib/prisma";
import { recordClick } from "../lib/clickRecorder";
import { cacheGet, cacheSet, cacheSetNotFound } from "../lib/linkCache";
import { SHORT_CODE_PATTERN } from "../lib/validation";

// Synchronous, no I/O: just queues the click in memory (see clickRecorder.ts).
function track(req: Request, linkId: number): void {
  recordClick({ linkId, referrer: req.get("referer"), userAgent: req.get("user-agent") });
}

export async function redirectByShortCode(req: Request, res: Response): Promise<void> {
  const shortCode = req.params.shortCode;
  // Reject anything that can't be a stored code (e.g. /favicon.ico, /robots.txt, scanners)
  // before touching the cache or database.
  if (typeof shortCode !== "string" || !SHORT_CODE_PATTERN.test(shortCode)) {
    throw new AppError(404, "Short link not found");
  }

  // 1. Cache (Redis). X-Cache header makes the behaviour visible for debugging/benchmarks.
  const cached = await cacheGet(shortCode);
  if (cached.status === "hit") {
    res.setHeader("X-Cache", "HIT");
    track(req, cached.linkId);
    res.redirect(302, cached.longUrl);
    return;
  }
  if (cached.status === "hit-not-found") {
    res.setHeader("X-Cache", "HIT");
    throw new AppError(404, "Short link not found");
  }

  // 2. Cache miss -> source of truth (Postgres), then populate the cache.
  res.setHeader("X-Cache", "MISS");
  const link = await prisma.link.findUnique({ where: { shortCode } });
  if (!link) {
    await cacheSetNotFound(shortCode);
    throw new AppError(404, "Short link not found");
  }

  await cacheSet(shortCode, link.id, link.longUrl);
  track(req, link.id);
  res.redirect(302, link.longUrl);
}
