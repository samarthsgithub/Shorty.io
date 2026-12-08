import Redis from "ioredis";
import { env } from "../config/env";

// Null when caching is disabled (no REDIS_URL).
export const redis: Redis | null = env.redisUrl
  ? new Redis(env.redisUrl, {
      // The cache must never make the app slower or less available than having
      // no cache. So: fail fast instead of queueing commands while disconnected,
      // and give up on a single command quickly.
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      commandTimeout: 200,
      connectTimeout: 1000,
      // keep reconnecting in the background with capped backoff
      retryStrategy: (times) => Math.min(times * 200, 5000),
    })
  : null;

let lastLoggedError = 0;
redis?.on("error", (err) => {
  // ioredis emits an error on every failed reconnect; log at most once per 30s.
  const now = Date.now();
  if (now - lastLoggedError > 30_000) {
    lastLoggedError = now;
    console.error(`[redis] ${err.message} (falling back to database)`);
  }
});
