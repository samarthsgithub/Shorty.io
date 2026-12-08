import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../../src/app";
import { prisma } from "../../src/lib/prisma";

beforeEach(async () => {
  await prisma.link.deleteMany();
  await prisma.user.deleteMany();
});
afterAll(() => prisma.$disconnect());

const creds = { email: "Alice@Example.com", password: "supersecret1" };

async function signupAs(email: string) {
  const res = await request(app).post("/api/auth/signup").send({ email, password: "supersecret1" });
  return res.body.token as string;
}
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

describe("signup", () => {
  it("creates a user, normalises email, returns a token and no password data", async () => {
    const res = await request(app).post("/api/auth/signup").send(creds);
    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe("alice@example.com");
    expect(res.body.token).toBeTypeOf("string");
    expect(JSON.stringify(res.body)).not.toMatch(/password|hash/i);
  });

  it("stores a hash, not the password", async () => {
    await request(app).post("/api/auth/signup").send(creds);
    const user = await prisma.user.findFirstOrThrow();
    expect(user.passwordHash).not.toContain(creds.password);
    expect(user.passwordHash.startsWith("scrypt$")).toBe(true);
  });

  it("returns 409 for a duplicate email (case-insensitive)", async () => {
    await request(app).post("/api/auth/signup").send(creds);
    const res = await request(app).post("/api/auth/signup").send({ ...creds, email: "ALICE@example.com" });
    expect(res.status).toBe(409);
  });

  it.each([
    ["bad email", { email: "nope", password: "supersecret1" }],
    ["short password", { email: "a@b.com", password: "short" }],
    ["missing fields", {}],
  ])("rejects %s", async (_n, body) => {
    expect((await request(app).post("/api/auth/signup").send(body)).status).toBe(400);
  });
});

describe("login", () => {
  it("logs in with correct credentials", async () => {
    await request(app).post("/api/auth/signup").send(creds);
    const res = await request(app).post("/api/auth/login").send(creds);
    expect(res.status).toBe(200);
    expect(res.body.token).toBeTypeOf("string");
  });

  it("gives the same 401 for wrong password and unknown user", async () => {
    await request(app).post("/api/auth/signup").send(creds);
    const wrong = await request(app).post("/api/auth/login").send({ ...creds, password: "wrongwrong1" });
    const unknown = await request(app).post("/api/auth/login").send({ email: "who@x.com", password: "wrongwrong1" });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);
  });
});

describe("GET /api/auth/me", () => {
  it("returns the current user", async () => {
    const token = await signupAs("me@x.com");
    const res = await request(app).get("/api/auth/me").set(bearer(token));
    expect(res.status).toBe(200);
    expect(res.body.email).toBe("me@x.com");
  });

  it.each([
    ["no header", undefined],
    ["wrong scheme", "Basic abc"],
    ["garbage token", "Bearer abc.def.ghi"],
  ])("401 with %s", async (_n, header) => {
    const req = request(app).get("/api/auth/me");
    if (header) req.set("Authorization", header);
    expect((await req).status).toBe(401);
  });
});

describe("links and ownership", () => {
  it("attaches the link to the logged-in user", async () => {
    const token = await signupAs("a@x.com");
    await request(app).post("/api/links").set(bearer(token)).send({ longUrl: "https://example.com" }).expect(201);
    const list = await request(app).get("/api/links").set(bearer(token));
    expect(list.body.links).toHaveLength(1);
  });

  it("still allows anonymous creation, which is not listed for anyone", async () => {
    const token = await signupAs("a@x.com");
    await request(app).post("/api/links").send({ longUrl: "https://example.com" }).expect(201);
    expect((await request(app).get("/api/links").set(bearer(token))).body.links).toHaveLength(0);
  });

  it("rejects an invalid token on create instead of treating it as anonymous", async () => {
    const res = await request(app).post("/api/links").set(bearer("bad.token.here")).send({ longUrl: "https://example.com" });
    expect(res.status).toBe(401);
  });

  it("requires auth to list and delete", async () => {
    expect((await request(app).get("/api/links")).status).toBe(401);
    expect((await request(app).delete("/api/links/1")).status).toBe(401);
  });

  it("only lists the caller's own links", async () => {
    const a = await signupAs("a@x.com");
    const b = await signupAs("b@x.com");
    await request(app).post("/api/links").set(bearer(a)).send({ longUrl: "https://a.com" });
    await request(app).post("/api/links").set(bearer(b)).send({ longUrl: "https://b.com" });
    const list = await request(app).get("/api/links").set(bearer(a));
    expect(list.body.links.map((l: { longUrl: string }) => l.longUrl)).toEqual(["https://a.com"]);
  });

  it("paginates with a cursor, newest first", async () => {
    const t = await signupAs("a@x.com");
    for (let i = 0; i < 5; i++) {
      await request(app).post("/api/links").set(bearer(t)).send({ longUrl: `https://e.com/${i}` });
    }
    const p1 = await request(app).get("/api/links?limit=2").set(bearer(t));
    expect(p1.body.links.map((l: { longUrl: string }) => l.longUrl)).toEqual(["https://e.com/4", "https://e.com/3"]);
    const p2 = await request(app).get(`/api/links?limit=2&cursor=${p1.body.nextCursor}`).set(bearer(t));
    expect(p2.body.links.map((l: { longUrl: string }) => l.longUrl)).toEqual(["https://e.com/2", "https://e.com/1"]);
    const p3 = await request(app).get(`/api/links?limit=2&cursor=${p2.body.nextCursor}`).set(bearer(t));
    expect(p3.body.links).toHaveLength(1);
    expect(p3.body.nextCursor).toBeNull();
  });

  it("owner can delete, and the short link stops working", async () => {
    const t = await signupAs("a@x.com");
    const created = await request(app).post("/api/links").set(bearer(t)).send({ longUrl: "https://e.com", customAlias: "bye-bye" });
    await request(app).get("/bye-bye").expect(302);
    await request(app).delete(`/api/links/${created.body.id}`).set(bearer(t)).expect(204);
    await request(app).get("/bye-bye").expect(404);
  });

  it("another user cannot delete your link (404, link survives)", async () => {
    const a = await signupAs("a@x.com");
    const b = await signupAs("b@x.com");
    const created = await request(app).post("/api/links").set(bearer(a)).send({ longUrl: "https://e.com", customAlias: "mine-only" });
    await request(app).delete(`/api/links/${created.body.id}`).set(bearer(b)).expect(404);
    await request(app).get("/mine-only").expect(302);
  });

  it("400 for a non-numeric link id", async () => {
    const t = await signupAs("a@x.com");
    await request(app).delete("/api/links/abc").set(bearer(t)).expect(400);
  });
});
