import { describe, expect, it } from "vitest";
import { ALPHABET, generateShortCode } from "../../src/lib/shortCode";

describe("generateShortCode", () => {
  it("defaults to 7 characters", () => {
    expect(generateShortCode()).toHaveLength(7);
  });

  it("respects a custom length", () => {
    expect(generateShortCode(12)).toHaveLength(12);
  });

  it("only uses base62 characters", () => {
    for (let i = 0; i < 200; i++) {
      expect(generateShortCode()).toMatch(/^[0-9A-Za-z]+$/);
    }
  });

  it("does not produce duplicates in a reasonable sample", () => {
    const codes = new Set(Array.from({ length: 5000 }, () => generateShortCode()));
    expect(codes.size).toBe(5000);
  });

  it("uses the whole alphabet roughly uniformly (no modulo bias)", () => {
    const counts = new Map<string, number>();
    const n = 62 * 2000;
    const sample = generateShortCode(n);
    for (const ch of sample) counts.set(ch, (counts.get(ch) ?? 0) + 1);
    expect(counts.size).toBe(ALPHABET.length);
    // expected 2000 each; allow generous +/-20% to keep the test non-flaky
    for (const c of counts.values()) {
      expect(c).toBeGreaterThan(1600);
      expect(c).toBeLessThan(2400);
    }
  });
});
