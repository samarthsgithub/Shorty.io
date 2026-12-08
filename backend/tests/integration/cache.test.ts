import Redis from "ioredis";
import request from "supertest";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const REDIS_URL = process.env.TEST_REDIS_URL ?? "redis://localhost:6379/1";
const DEAD_REDIS_URL = "redis://localhost:6399/0"; // nothing listens here

let probe: Redis; // direct handle for inspecting/flushing the test Redis DB
let closers: Array<() => Promise<unknown>> = [];

// Each test gets a fresh copy of the app wired to the Redis URL we choose.
async function loadApp(redisUrl: string) {
  vi.stubEnv("REDIS_URL", redisUrl);
  vi.resetModules();
  const { app } = await import("../../src/app");
  const { prisma } = await import("../../src/lib/prisma");
  const { cacheClose } = await import("../../src/lib/linkCache");
  const { redis } = await import("../../src/lib/redis");
  // Fail-fast mode rejects commands until the connection is up, so wait for it.
  if (redisUrl === REDIS_URL && redis) {
    for (let i = 0; i < 50 && redis.status !== "ready"; i++) await new Promise((r) => setTimeout(r, 20));
  }
  closers.push(() => prisma.$disconnect(), cacheClose);
  return { app, prisma };
}

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

beforeAll(() => {
  probe = new Redis(REDIS_URL);
});

beforeEach(async () => {
  await probe.flushdb();
});

afterEach(async () => {
  await Promise.all(closers.map((c) => c()));
  closers = [];
  vi.unstubAllEnvs();
});

describe("redirect caching (Redis up)", () => {
  it("first request is a MISS, the second is a HIT, both redirect correctly", async () => {
    const { app, prisma } = await loadApp(REDIS_URL);
    await prisma.link.deleteMany();
    await request(app).post("/api/links").send({ longUrl: "https://example.com/x", customAlias: "cached1" });

    const first = await request(app).get("/cached1");
    expect(first.status).toBe(302);
    expect(first.headers["x-cache"]).toBe("MISS");

    const second = await request(app).get("/cached1");
    expect(second.status).toBe(302);
    expect(second.headers["x-cache"]).toBe("HIT");
    expect(second.headers.location).toBe("https://example.com/x");
  });

  it("serves hits without touching the database", async () => {
    const { app, prisma } = await loadApp(REDIS_URL);
    await prisma.link.deleteMany();
    await request(app).post("/api/links").send({ longUrl: "https://example.com/y", customAlias: "nodb" });
    await request(app).get("/nodb"); // warm the cache

    await prisma.link.deleteMany(); // remove the row behind the cache's back
    const res = await request(app).get("/nodb");
    expect(res.status).toBe(302);
    expect(res.headers["x-cache"]).toBe("HIT");
  });

  it("cache hits still record clicks against the right link", async () => {
    const { app, prisma } = await loadApp(REDIS_URL);
    const { flushClicks } = await import("../../src/lib/clickRecorder");
    await prisma.link.deleteMany();
    await request(app).post("/api/links").send({ longUrl: "https://example.com/c", customAlias: "hit-clicks" });

    await request(app).get("/hit-clicks"); // MISS
    const hit = await request(app).get("/hit-clicks"); // HIT
    expect(hit.headers["x-cache"]).toBe("HIT");
    await flushClicks();

    const link = await prisma.link.findUniqueOrThrow({ where: { shortCode: "hit-clicks" } });
    expect(await prisma.clickEvent.count({ where: { linkId: link.id } })).toBe(2);
  });

  it("stores entries with a TTL (they expire on their own)", async () => {
    const { app, prisma } = await loadApp(REDIS_URL);
    await prisma.link.deleteMany();
    await request(app).post("/api/links").send({ longUrl: "https://example.com/t", customAlias: "ttl-test" });
    await request(app).get("/ttl-test");
    const ttl = await probe.ttl("link:ttl-test");
    expect(ttl).toBeGreaterThan(3000); // ~3600s +/- 10% jitter
    expect(ttl).toBeLessThanOrEqual(3960);
  });

  it("negative-caches unknown codes with a short TTL", async () => {
    const { app } = await loadApp(REDIS_URL);
    const first = await request(app).get("/ghost-code");
    expect(first.status).toBe(404);
    expect(first.headers["x-cache"]).toBe("MISS");

    const second = await request(app).get("/ghost-code");
    expect(second.status).toBe(404);
    expect(second.headers["x-cache"]).toBe("HIT");

    const ttl = await probe.ttl("link:ghost-code");
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(30);
  });

  it("creating a link clears a cached 'not found' for that alias", async () => {
    const { app, prisma } = await loadApp(REDIS_URL);
    await prisma.link.deleteMany();
    await request(app).get("/soon-created").expect(404); // caches "not found"
    await request(app).post("/api/links").send({ longUrl: "https://example.com/z", customAlias: "soon-created" }).expect(201);
    await request(app).get("/soon-created").expect(302);
  });

  it("deleting a link invalidates its cache entry", async () => {
    const { app, prisma } = await loadApp(REDIS_URL);
    await prisma.link.deleteMany();
    await prisma.user.deleteMany();
    const { body } = await request(app).post("/api/auth/signup").send({ email: "c@x.com", password: "supersecret1" });
    const created = await request(app)
      .post("/api/links").set(bearer(body.token))
      .send({ longUrl: "https://example.com/d", customAlias: "del-me" });

    await request(app).get("/del-me").expect(302);
    expect(await probe.exists("link:del-me")).toBe(1);

    await request(app).delete(`/api/links/${created.body.id}`).set(bearer(body.token)).expect(204);
    expect(await probe.exists("link:del-me")).toBe(0);
    await request(app).get("/del-me").expect(404);
    await prisma.user.deleteMany();
  });

  it("health reports cache up", async () => {
    const { app } = await loadApp(REDIS_URL);
    const res = await request(app).get("/health");
    expect(res.body).toEqual({ status: "ok", db: "up", cache: "up" });
  });
});

describe("Redis down: graceful degradation", () => {
  it("redirects still work straight from Postgres", async () => {
    const { app, prisma } = await loadApp(DEAD_REDIS_URL);
    await prisma.link.deleteMany();
    await request(app).post("/api/links").send({ longUrl: "https://example.com/fallback", customAlias: "fallback" }).expect(201);

    const res = await request(app).get("/fallback");
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe("https://example.com/fallback");
    expect(res.headers["x-cache"]).toBe("MISS");
  });

  it("health is 200 'degraded', not a failure", async () => {
    const { app } = await loadApp(DEAD_REDIS_URL);
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "degraded", db: "up", cache: "down" });
  });
});
