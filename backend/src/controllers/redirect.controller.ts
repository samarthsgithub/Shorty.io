import type { Request, Response } from "express";
import { AppError } from "../middleware/AppError";
import { prisma } from "../lib/prisma";
import { cacheGet, cacheSet, cacheSetNotFound } from "../lib/linkCache";
import { SHORT_CODE_PATTERN } from "../lib/validation";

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

  await cacheSet(shortCode, link.longUrl);
  res.redirect(302, link.longUrl);
}
