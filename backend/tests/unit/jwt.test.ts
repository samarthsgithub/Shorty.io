import jwt from "jsonwebtoken";
import { describe, expect, it } from "vitest";
import { signToken, verifyToken } from "../../src/lib/jwt";

describe("jwt", () => {
  it("round-trips a user id", () => {
    expect(verifyToken(signToken(42))).toBe(42);
  });

  it("rejects garbage and tampered tokens", () => {
    expect(verifyToken("nope")).toBeNull();
    const t = signToken(1);
    expect(verifyToken(t.slice(0, -2) + "xx")).toBeNull();
  });

  it("rejects tokens signed with another secret", () => {
    expect(verifyToken(jwt.sign({}, "x".repeat(40), { subject: "1" }))).toBeNull();
  });

  it("rejects alg=none tokens", () => {
    const none = jwt.sign({}, "", { subject: "1", algorithm: "none" });
    expect(verifyToken(none)).toBeNull();
  });

  it("rejects expired tokens", () => {
    const expired = jwt.sign({}, process.env.JWT_SECRET!, { subject: "1", expiresIn: -10 });
    expect(verifyToken(expired)).toBeNull();
  });
});
