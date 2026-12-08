import type { Request, Response } from "express";
import { AppError } from "../middleware/AppError";
import { credentialsSchema } from "../lib/validation";
import { getUser, login, signup } from "../services/auth.service";

function parseCredentials(body: unknown) {
  const parsed = credentialsSchema.safeParse(body ?? {});
  if (!parsed.success) {
    throw new AppError(400, parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  }
  return parsed.data;
}

export async function postSignup(req: Request, res: Response): Promise<void> {
  res.status(201).json(await signup(parseCredentials(req.body)));
}

export async function postLogin(req: Request, res: Response): Promise<void> {
  res.status(200).json(await login(parseCredentials(req.body)));
}

export async function getMe(req: Request, res: Response): Promise<void> {
  res.status(200).json(await getUser(req.userId!));
}
