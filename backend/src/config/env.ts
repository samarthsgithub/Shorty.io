import "dotenv/config";

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function requiredSecret(name: string): string {
  const value = required(name);
  if (value.length < 32) {
    throw new Error(`${name} must be at least 32 characters`);
  }
  return value;
}

const port = Number(process.env.PORT ?? 3001);

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  port,
  databaseUrl: required("DATABASE_URL"),
  jwtSecret: requiredSecret("JWT_SECRET"),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? "7d",
  // Public base URL of this service. Used to build short URLs and to refuse
  // shortening links that point back at ourselves (redirect loops).
  baseUrl: process.env.BASE_URL ?? `http://localhost:${port}`,
  // Comma-separated list of allowed browser origins. "*" only in development.
  corsOrigins: (process.env.CORS_ORIGIN ?? "http://localhost:3000")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  // Set to the number of reverse proxies in front of the app (e.g. 1 behind nginx/Railway)
  // so req.ip (used by rate limiting) is the real client IP.
  trustProxy: Number(process.env.TRUST_PROXY ?? 0),
  rateLimit: {
    createPerMinute: Number(process.env.RATE_LIMIT_CREATE_PER_MIN ?? 10),
    authPerMinute: Number(process.env.RATE_LIMIT_AUTH_PER_MIN ?? 10),
    redirectPerMinute: Number(process.env.RATE_LIMIT_REDIRECT_PER_MIN ?? 300),
  },
};
