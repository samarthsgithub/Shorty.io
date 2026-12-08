import type { Request, Response } from "express";
import { AppError } from "../middleware/AppError";
import { createShortLink, deleteUserLink, listUserLinks } from "../services/link.service";
import { getLinkStats } from "../services/stats.service";
import { createLinkSchema, linkIdSchema, listLinksQuerySchema, statsQuerySchema } from "../lib/validation";

export async function postLink(req: Request, res: Response): Promise<void> {
  const parsed = createLinkSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new AppError(400, parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "));
  }

  const link = await createShortLink({ ...parsed.data, userId: req.userId });
  res.status(201).json(link);
}

export async function getLinks(req: Request, res: Response): Promise<void> {
  const parsed = listLinksQuerySchema.safeParse(req.query);
  if (!parsed.success) throw new AppError(400, "Invalid limit or cursor");
  res.status(200).json(await listUserLinks(req.userId!, parsed.data.limit, parsed.data.cursor));
}

export async function deleteLink(req: Request, res: Response): Promise<void> {
  const id = linkIdSchema.safeParse(req.params.id);
  if (!id.success) throw new AppError(400, "Invalid link id");
  await deleteUserLink(req.userId!, id.data);
  res.status(204).end();
}

export async function getStats(req: Request, res: Response): Promise<void> {
  const id = linkIdSchema.safeParse(req.params.id);
  if (!id.success) throw new AppError(400, "Invalid link id");
  const query = statsQuerySchema.safeParse(req.query);
  if (!query.success) throw new AppError(400, "days must be between 1 and 90");
  res.status(200).json(await getLinkStats(req.userId!, id.data, query.data.days));
}
