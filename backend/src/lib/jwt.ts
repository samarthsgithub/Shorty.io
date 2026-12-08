import jwt, { type SignOptions } from "jsonwebtoken";
import { env } from "../config/env";

interface TokenPayload {
  sub: string; // user id
}

export function signToken(userId: number): string {
  return jwt.sign({}, env.jwtSecret, {
    subject: String(userId),
    expiresIn: env.jwtExpiresIn as SignOptions["expiresIn"],
    algorithm: "HS256",
  });
}

// Returns the user id, or null if the token is invalid/expired.
export function verifyToken(token: string): number | null {
  try {
    // Pin the algorithm: never let the token choose it (alg=none attacks).
    const payload = jwt.verify(token, env.jwtSecret, { algorithms: ["HS256"] }) as TokenPayload;
    const id = Number(payload.sub);
    return Number.isInteger(id) ? id : null;
  } catch {
    return null;
  }
}
