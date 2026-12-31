import { describe, expect, it } from "vitest";
import {
  hashPassword,
  newSessionToken,
  normalizeEmail,
  safeEqual,
  verifyPassword,
} from "../auth";

describe("safeEqual", () => {
  it("matches equal strings", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
  });
  it("rejects different strings and lengths", () => {
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
    expect(safeEqual("", "a")).toBe(false);
  });
});

describe("hashPassword / verifyPassword", () => {
  it("round-trips a password", async () => {
    const stored = await hashPassword("hunter2-hunter2");
    expect(await verifyPassword("hunter2-hunter2", stored)).toBe(true);
  });
  it("rejects a wrong password", async () => {
    const stored = await hashPassword("correct-horse");
    expect(await verifyPassword("battery-staple", stored)).toBe(false);
  });
  it("salts each hash uniquely", async () => {
    expect(await hashPassword("same")).not.toBe(await hashPassword("same"));
  });
  it("never matches an empty stored hash (user without login)", async () => {
    expect(await verifyPassword("", "")).toBe(false);
    expect(await verifyPassword("anything", "")).toBe(false);
  });
  it("rejects malformed stored values", async () => {
    expect(await verifyPassword("pw", "not-a-hash")).toBe(false);
    expect(await verifyPassword("pw", "deadbeef")).toBe(false);
    expect(await verifyPassword("pw", `${await hashPassword("pw")}:extra`)).toBe(false);
  });
});

describe("newSessionToken", () => {
  it("is 64 hex chars", () => {
    expect(newSessionToken()).toMatch(/^[0-9a-f]{64}$/);
  });
  it("is unique per call", () => {
    expect(newSessionToken()).not.toBe(newSessionToken());
  });
});

describe("normalizeEmail", () => {
  it("lowercases and trims", () => {
    expect(normalizeEmail("  Broker@Firm.COM ")).toBe("broker@firm.com");
  });
  it("rejects invalid emails", () => {
    expect(normalizeEmail("")).toBeNull();
    expect(normalizeEmail("not-an-email")).toBeNull();
    expect(normalizeEmail("a@b")).toBeNull();
    expect(normalizeEmail("a b@c.com")).toBeNull();
  });
});
