import cors from "cors";
import express from "express";
import helmet from "helmet";
import morgan from "morgan";
import { env } from "./config/env";
import { redirectByShortCode } from "./controllers/redirect.controller";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler";
import { redirectLimiter } from "./middleware/rateLimit";
import { authRouter } from "./routes/auth.routes";
import { healthRouter } from "./routes/health.routes";
import { linkRouter } from "./routes/link.routes";

export const app = express();

app.disable("x-powered-by");
// Needed so req.ip (rate limiting key) is the client IP, not the proxy's.
if (env.trustProxy > 0) app.set("trust proxy", env.trustProxy);

app.use(helmet());
app.use(cors({ origin: env.corsOrigins }));
app.use(express.json({ limit: "10kb" }));
if (env.nodeEnv !== "test") {
  app.use(morgan(env.nodeEnv === "development" ? "dev" : "combined"));
}

app.use("/health", healthRouter);
app.use("/api/auth", authRouter);
app.use("/api/links", linkRouter);

// Kept separate from /api/links: this is the public, high-traffic redirect
// path, not a REST resource endpoint.
app.get("/:shortCode", redirectLimiter, redirectByShortCode);

app.use(notFoundHandler);
app.use(errorHandler);
