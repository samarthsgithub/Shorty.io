import { rateLimit } from "express-rate-limit";
import { env } from "../config/env";

function limiter(limit: number, message: string) {
  return rateLimit({
    windowMs: 60_000,
    limit,
    standardHeaders: "draft-7", // RateLimit-* headers so clients can back off
    legacyHeaders: false,
    message: { error: message },
  });
}

// Creating links is the abuse-prone write path: tight limit per IP.
export const createLinkLimiter = limiter(env.rateLimit.createPerMinute, "Too many links created, slow down");
// Redirects are the hot path: generous limit, mostly to stop scrapers/enumeration of codes.
export const redirectLimiter = limiter(env.rateLimit.redirectPerMinute, "Too many requests");
// Login/signup: tight limit to slow credential stuffing and brute force.
export const authLimiter = limiter(env.rateLimit.authPerMinute, "Too many attempts, try again later");
