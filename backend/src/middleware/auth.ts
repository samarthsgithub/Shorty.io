import type { NextFunction, Request, Response } from "express";
import { verifyToken } from "../lib/jwt";
import { AppError } from "./AppError";

declare global {
  namespace Express {
    interface Request {
      userId?: number;
    }
  }
}

function extractUserId(req: Request): number | null | undefined {
  const header = req.headers.authorization;
  if (!header) return undefined; // no credentials supplied
  const [scheme, token] = header.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) return null;
  return verifyToken(token);
}

// Route requires a logged-in user.
export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const userId = extractUserId(req);
  if (!userId) throw new AppError(401, "Authentication required");
  req.userId = userId;
  next();
}

// Route works anonymously, but if a token is sent it must be valid
// (a bad token is an error, not silently treated as anonymous).
export function optionalAuth(req: Request, _res: Response, next: NextFunction): void {
  const userId = extractUserId(req);
  if (userId === null) throw new AppError(401, "Invalid or expired token");
  if (userId !== undefined) req.userId = userId;
  next();
}
