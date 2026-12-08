import { env } from "../config/env";
import { redis } from "./redis";

// Cache-aside for the redirect hot path:  shortCode -> longUrl.
//
// Every function here swallows Redis errors and degrades to "cache miss", so a
// Redis outage costs performance, never correctness or availability.

const key = (shortCode: string) => `link:${shortCode}`;
// Marker stored for codes that don't exist (negative caching). Can't collide with
// a real value because real values are always full http(s) URLs.
const NOT_FOUND = "__NOT_FOUND__";

export type CacheResult =
  | { status: "hit"; linkId: number; longUrl: string }
  | { status: "hit-not-found" }
  | { status: "miss" }; // not cached, or cache unavailable

export async function cacheGet(shortCode: string): Promise<CacheResult> {
  if (!redis) return { status: "miss" };
  try {
    const value = await redis.get(key(shortCode));
    if (value === null) return { status: "miss" };
    if (value === NOT_FOUND) return { status: "hit-not-found" };
    // Value is "<id>|<url>". The id lets a cache hit still attribute the click to a link
    // without a DB lookup. (Ids are digits, so the first "|" is always the separator.)
    const sep = value.indexOf("|");
    const linkId = Number(value.slice(0, sep));
    if (sep < 1 || !Number.isInteger(linkId)) return { status: "miss" }; // unreadable entry: treat as miss
    return { status: "hit", linkId, longUrl: value.slice(sep + 1) };
  } catch {
    return { status: "miss" };
  }
}

// Random +/-10% on the TTL so a burst of links created together doesn't
// expire (and stampede the database) at the same instant.
function jitter(seconds: number): number {
  return Math.max(1, Math.round(seconds * (0.9 + Math.random() * 0.2)));
}

export async function cacheSet(shortCode: string, linkId: number, longUrl: string): Promise<void> {
  if (!redis) return;
  try {
    await redis.set(key(shortCode), `${linkId}|${longUrl}`, "EX", jitter(env.cacheTtlSeconds));
  } catch {
    /* cache is best-effort */
  }
}

export async function cacheSetNotFound(shortCode: string): Promise<void> {
  if (!redis) return;
  try {
    await redis.set(key(shortCode), NOT_FOUND, "EX", env.cacheNotFoundTtlSeconds);
  } catch {
    /* best-effort */
  }
}

// Called when a link is created or deleted, so the cache can't serve a stale answer.
export async function cacheInvalidate(shortCode: string): Promise<void> {
  if (!redis) return;
  try {
    await redis.del(key(shortCode));
  } catch {
    /* worst case the entry expires via TTL */
  }
}

export type CacheStatus = "up" | "down" | "disabled";
export async function cacheHealth(): Promise<CacheStatus> {
  if (!redis) return "disabled";
  try {
    return (await redis.ping()) === "PONG" ? "up" : "down";
  } catch {
    return "down";
  }
}

export async function cacheClose(): Promise<void> {
  try {
    await redis?.quit();
  } catch {
    redis?.disconnect();
  }
}
