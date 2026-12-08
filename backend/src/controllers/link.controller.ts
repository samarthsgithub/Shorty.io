import type { Request, Response } from "express";
import { AppError } from "../middleware/AppError";
import { createShortLink } from "../services/link.service";
import { createLinkSchema } from "../lib/validation";

export async function postLink(req: Request, res: Response): Promise<void> {
  const parsed = createLinkSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new AppError(400, parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "));
  }

  const link = await createShortLink(parsed.data);
  res.status(201).json(link);
}
