import { describe, expect, it } from "vitest";
import { createLinkSchema } from "../../src/lib/validation";

const ok = (v: unknown) => createLinkSchema.safeParse(v).success;

describe("createLinkSchema", () => {
  it("accepts a plain URL", () => {
    expect(ok({ longUrl: "https://example.com" })).toBe(true);
  });

  it("requires longUrl", () => {
    expect(ok({})).toBe(false);
    expect(ok({ longUrl: "   " })).toBe(false);
    expect(ok({ longUrl: 5 })).toBe(false);
  });

  it("rejects very long URLs", () => {
    expect(ok({ longUrl: "https://example.com/" + "a".repeat(2100) })).toBe(false);
  });

  it.each(["my-link", "abc", "A_b-9", "a".repeat(32)])("accepts alias %s", (customAlias) => {
    expect(ok({ longUrl: "https://e.com", customAlias })).toBe(true);
  });

  it.each(["", "ab", "a".repeat(33), "has space", "a/b", "ünï", "../x"])("rejects alias %j", (customAlias) => {
    expect(ok({ longUrl: "https://e.com", customAlias })).toBe(false);
  });

  it.each(["api", "API", "Health", "admin"])("rejects reserved alias %s", (customAlias) => {
    expect(ok({ longUrl: "https://e.com", customAlias })).toBe(false);
  });
});
