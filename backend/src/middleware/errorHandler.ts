import type { NextFunction, Request, Response } from "express";
import { AppError } from "./AppError";

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.path}` });
}

// Express identifies error-handling middleware by its 4-argument signature,
// so `next` must stay even though it's unused.
export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }

  // Errors from Express's body parser (malformed JSON, payload too large) carry
  // a 4xx status. Pass those through instead of reporting them as server faults.
  if (typeof err === "object" && err !== null && "status" in err) {
    const status = (err as { status: unknown }).status;
    if (typeof status === "number" && status >= 400 && status < 500) {
      const message = status === 413 ? "Request body too large" : "Invalid request body";
      res.status(status).json({ error: message });
      return;
    }
  }

  console.error(err);
  res.status(500).json({ error: "Internal server error" });
}
