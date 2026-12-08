import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../../src/app";
import { flushClicks, pendingClicks, recordClick, referrerHost } from "../../src/lib/clickRecorder";
import { prisma } from "../../src/lib/prisma";

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

beforeEach(async () => {
  await flushClicks(); // drain anything buffered by earlier tests
  await prisma.link.deleteMany(); // cascades to ClickEvent
  await prisma.user.deleteMany();
});
afterAll(async () => {
  await flushClicks();
  await prisma.$disconnect();
});

async function setup(alias = "stats-link") {
  const { body } = await request(app).post("/api/auth/signup").send({ email: "s@x.com", password: "supersecret1" });
  const link = await request(app).post("/api/links").set(bearer(body.token)).send({ longUrl: "https://example.com", customAlias: alias });
  return { token: body.token as string, link: link.body };
}

describe("referrerHost", () => {
  it("keeps only the lowercase host", () => {
    expect(referrerHost("https://Twitter.com/some/path?token=secret")).toBe("twitter.com");
  });
  it("returns null for missing or invalid referrers", () => {
    expect(referrerHost(undefined)).toBeNull();
    expect(referrerHost("not a url")).toBeNull();
  });
});

describe("click recorder", () => {
  it("buffers in memory and writes nothing until flushed", async () => {
    const { link } = await setup();
    recordClick({ linkId: link.id });
    recordClick({ linkId: link.id });
    expect(pendingClicks()).toBe(2);
    expect(await prisma.clickEvent.count()).toBe(0);
    await flushClicks();
    expect(pendingClicks()).toBe(0);
    expect(await prisma.clickEvent.count()).toBe(2);
  });

  it("a click for a since-deleted link doesn't break the batch", async () => {
    const { link } = await setup();
    recordClick({ linkId: link.id });
    recordClick({ linkId: 99999999 }); // link that no longer exists
    await expect(flushClicks()).resolves.toBeUndefined();
    expect(await prisma.clickEvent.count()).toBe(1); // the valid one survived
  });

  it("caps the buffer, dropping the oldest", async () => {
    vi.stubEnv("CLICK_MAX_BUFFER", "3");
    vi.stubEnv("CLICK_BATCH_SIZE", "1000");
    vi.resetModules();
    const rec = await import("../../src/lib/clickRecorder");
    for (let i = 0; i < 10; i++) rec.recordClick({ linkId: 1, userAgent: `ua-${i}` });
    expect(rec.pendingClicks()).toBe(3);
    vi.unstubAllEnvs();
    const { prisma: p2 } = await import("../../src/lib/prisma");
    await p2.$disconnect();
  });
});

describe("redirect records clicks", () => {
  it("each redirect adds one click with referrer host and user agent", async () => {
    await setup("tracked");
    await request(app).get("/tracked").set("Referer", "https://news.ycombinator.com/item?id=1").set("User-Agent", "TestBrowser/1.0").expect(302);
    await request(app).get("/tracked").expect(302);
    await flushClicks();

    const clicks = await prisma.clickEvent.findMany({ orderBy: { id: "asc" } });
    expect(clicks).toHaveLength(2);
    expect(clicks[0].referrer).toBe("news.ycombinator.com");
    expect(clicks[0].userAgent).toBe("TestBrowser/1.0");
    expect(clicks[1].referrer).toBeNull();
  });

  it("404s are not counted", async () => {
    await request(app).get("/nothing-here").expect(404);
    await flushClicks();
    expect(await prisma.clickEvent.count()).toBe(0);
  });

  it("the redirect does not wait for the database write", async () => {
    await setup("fast");
    await request(app).get("/fast").expect(302);
    expect(pendingClicks()).toBe(1); // still only in memory when the response is sent
  });

  it("deleting a link removes its click history", async () => {
    const { token, link } = await setup("gone");
    await request(app).get("/gone");
    await flushClicks();
    await request(app).delete(`/api/links/${link.id}`).set(bearer(token)).expect(204);
    expect(await prisma.clickEvent.count()).toBe(0);
  });
});

describe("GET /api/links/:id/stats", () => {
  it("returns totals, a zero-filled daily series and top referrers", async () => {
    const { token, link } = await setup("popular");
    for (let i = 0; i < 3; i++) await request(app).get("/popular").set("Referer", "https://twitter.com/x");
    await request(app).get("/popular").set("Referer", "https://reddit.com/r/y");
    await request(app).get("/popular");
    await flushClicks();

    const res = await request(app).get(`/api/links/${link.id}/stats?days=7`).set(bearer(token));
    expect(res.status).toBe(200);
    expect(res.body.totalClicks).toBe(5);
    expect(res.body.clicksInPeriod).toBe(5);
    expect(res.body.clicksByDay).toHaveLength(7);
    expect(res.body.clicksByDay.at(-1).clicks).toBe(5); // today is the last bucket
    expect(res.body.clicksByDay.slice(0, 6).every((d: { clicks: number }) => d.clicks === 0)).toBe(true);
    const top = res.body.topReferrers as { referrer: string; clicks: number }[];
    expect(top[0]).toEqual({ referrer: "twitter.com", clicks: 3 }); // highest first
    // the two single-click sources tie, so only assert membership
    expect(top.slice(1).map((r) => r.referrer).sort()).toEqual(["direct", "reddit.com"]);
  });

  it("a link with no clicks has zeros, not an error", async () => {
    const { token, link } = await setup();
    const res = await request(app).get(`/api/links/${link.id}/stats`).set(bearer(token));
    expect(res.body.totalClicks).toBe(0);
    expect(res.body.clicksByDay).toHaveLength(30);
    expect(res.body.topReferrers).toEqual([]);
  });

  it("only counts clicks inside the requested window in the daily series", async () => {
    const { token, link } = await setup();
    const old = new Date(Date.now() - 20 * 86_400_000);
    await prisma.clickEvent.create({ data: { linkId: link.id, createdAt: old } });
    const res = await request(app).get(`/api/links/${link.id}/stats?days=7`).set(bearer(token));
    expect(res.body.totalClicks).toBe(1); // all-time
    expect(res.body.clicksInPeriod).toBe(0); // not in the last 7 days
  });

  it("requires auth, enforces ownership, validates input", async () => {
    const { token, link } = await setup();
    expect((await request(app).get(`/api/links/${link.id}/stats`)).status).toBe(401);

    const other = await request(app).post("/api/auth/signup").send({ email: "o@x.com", password: "supersecret1" });
    expect((await request(app).get(`/api/links/${link.id}/stats`).set(bearer(other.body.token))).status).toBe(404);

    expect((await request(app).get(`/api/links/${link.id}/stats?days=999`).set(bearer(token))).status).toBe(400);
    expect((await request(app).get("/api/links/abc/stats").set(bearer(token))).status).toBe(400);
  });
});
