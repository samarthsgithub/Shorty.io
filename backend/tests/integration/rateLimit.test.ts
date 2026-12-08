import request from "supertest";
import { afterAll, describe, expect, it, vi } from "vitest";

describe("rate limiting", () => {
  it("returns 429 after the per-minute create limit", async () => {
    vi.stubEnv("RATE_LIMIT_CREATE_PER_MIN", "3");
    vi.resetModules();
    const { app } = await import("../../src/app");

    // invalid body => 400 but still counts toward the limit, so no DB writes needed
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) {
      statuses.push((await request(app).post("/api/links").send({})).status);
    }
    expect(statuses).toEqual([400, 400, 400, 429, 429]);

    const limited = await request(app).post("/api/links").send({});
    expect(limited.headers["ratelimit"] ?? limited.headers["ratelimit-policy"]).toBeDefined();
  });

  it("rate limits login attempts", async () => {
    vi.stubEnv("RATE_LIMIT_AUTH_PER_MIN", "2");
    vi.resetModules();
    const { app } = await import("../../src/app");
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      statuses.push((await request(app).post("/api/auth/login").send({})).status);
    }
    expect(statuses).toEqual([400, 400, 429, 429]);
  });

  afterAll(async () => {
    const { prisma } = await import("../../src/lib/prisma");
    await prisma.$disconnect();
  });
});
