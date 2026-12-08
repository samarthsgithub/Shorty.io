import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../../src/app";
import { prisma } from "../../src/lib/prisma";

beforeEach(async () => {
  await prisma.link.deleteMany();
  await prisma.user.deleteMany();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("GET /health", () => {
  it("reports db up", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", db: "up", cache: "disabled" });
  });
});

describe("GET /health/live", () => {
  it("answers 200 without checking dependencies", async () => {
    const res = await request(app).get("/health/live");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  it("also answers HEAD (what uptime monitors often send)", async () => {
    expect((await request(app).head("/health/live")).status).toBe(200);
  });
});

describe("POST /api/links", () => {
  it("creates a link with a generated code", async () => {
    const res = await request(app).post("/api/links").send({ longUrl: "https://example.com/page" });
    expect(res.status).toBe(201);
    expect(res.body.shortCode).toMatch(/^[0-9A-Za-z]{7}$/);
    expect(res.body.shortUrl).toBe(`http://short.test/${res.body.shortCode}`);
    expect(res.body.longUrl).toBe("https://example.com/page");
  });

  it("creates a link with a custom alias", async () => {
    const res = await request(app).post("/api/links").send({ longUrl: "https://example.com", customAlias: "my-alias" });
    expect(res.status).toBe(201);
    expect(res.body.shortCode).toBe("my-alias");
  });

  it("returns 409 when the alias is taken", async () => {
    const body = { longUrl: "https://example.com", customAlias: "taken" };
    await request(app).post("/api/links").send(body).expect(201);
    const res = await request(app).post("/api/links").send({ ...body, longUrl: "https://other.com" });
    expect(res.status).toBe(409);
  });

  it("handles concurrent creation of the same alias: exactly one wins", async () => {
    const body = { longUrl: "https://example.com", customAlias: "race" };
    const results = await Promise.all(Array.from({ length: 10 }, () => request(app).post("/api/links").send(body)));
    const statuses = results.map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(9);
  });

  it.each([
    ["missing longUrl", {}],
    ["non-http scheme", { longUrl: "ftp://example.com" }],
    ["javascript: scheme", { longUrl: "javascript:alert(1)" }],
    ["garbage", { longUrl: "not a url" }],
    ["reserved alias", { longUrl: "https://example.com", customAlias: "api" }],
    ["bad alias chars", { longUrl: "https://example.com", customAlias: "a b" }],
    ["own domain", { longUrl: "http://short.test/abc" }],
  ])("rejects %s with 400", async (_name, body) => {
    const res = await request(app).post("/api/links").send(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBeTypeOf("string");
  });

  it("rejects malformed JSON with 400", async () => {
    const res = await request(app).post("/api/links").set("content-type", "application/json").send("{bad json");
    expect(res.status).toBe(400);
  });

  it("rejects oversized bodies", async () => {
    const res = await request(app).post("/api/links").send({ longUrl: "https://e.com/" + "a".repeat(20_000) });
    expect(res.status).toBe(413);
  });
});

describe("GET /:shortCode", () => {
  it("redirects with 302 to the long URL", async () => {
    await request(app).post("/api/links").send({ longUrl: "https://example.com/dest", customAlias: "goto" });
    const res = await request(app).get("/goto");
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe("https://example.com/dest");
  });

  it("returns 404 for unknown codes", async () => {
    expect((await request(app).get("/doesnotexist")).status).toBe(404);
  });

  it("returns 404 for impossible codes without a DB lookup (e.g. favicon.ico)", async () => {
    expect((await request(app).get("/favicon.ico")).status).toBe(404);
  });

  it("does not shadow /health", async () => {
    expect((await request(app).get("/health")).body.status).toBe("ok");
  });
});

describe("security headers", () => {
  it("sets helmet headers and hides x-powered-by", async () => {
    const res = await request(app).get("/health");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });
});
