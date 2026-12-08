import type { Request, Response } from "express";
import { AppError } from "../middleware/AppError";
import { prisma } from "../lib/prisma";
import { SHORT_CODE_PATTERN } from "../lib/validation";

export async function redirectByShortCode(req: Request, res: Response): Promise<void> {
  const shortCode = req.params.shortCode;
  // Reject anything that can't be a stored code (e.g. /favicon.ico, /robots.txt, scanners)
  // before touching the database.
  if (typeof shortCode !== "string" || !SHORT_CODE_PATTERN.test(shortCode)) {
    throw new AppError(404, "Short link not found");
  }

  const link = await prisma.link.findUnique({ where: { shortCode } });
  if (!link) {
    throw new AppError(404, "Short link not found");
  }

  res.redirect(302, link.longUrl);
}
