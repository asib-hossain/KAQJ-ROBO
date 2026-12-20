import { describe, expect, it } from "vitest";

import { isCanonicalPhone, normalizeEmail, normalizePhone, samePhone } from "@/lib/auth/normalize";

describe("normalizeEmail", () => {
  it("lowercases and trims", () => {
    expect(normalizeEmail("  USER@Example.COM ")).toBe("user@example.com");
  });

  it("keeps already-normalized input stable", () => {
    expect(normalizeEmail("a.b@c.d")).toBe("a.b@c.d");
  });
});

describe("normalizePhone", () => {
  it("accepts Bangladeshi local mobile format", () => {
    expect(normalizePhone("01712345678")).toBe("+8801712345678");
    expect(normalizePhone("01812345678")).toBe("+8801812345678");
  });

  it("accepts BD country code without plus", () => {
    expect(normalizePhone("8801712345678")).toBe("+8801712345678");
  });

  it("keeps international E.164 numbers", () => {
    expect(normalizePhone("+8801712345678")).toBe("+8801712345678");
    expect(normalizePhone("+12025550123")).toBe("+12025550123");
  });

  it("strips separators", () => {
    expect(normalizePhone("+880 1712-345 678")).toBe("+8801712345678");
    expect(normalizePhone("(017) 1234-5678")).toBe("+8801712345678");
    expect(normalizePhone("+1 (202) 555-0123")).toBe("+12025550123");
  });

  it("converts 00 international prefix", () => {
    expect(normalizePhone("008801712345678")).toBe("+8801712345678");
  });

  it("prefixes bare digits with +", () => {
    expect(normalizePhone("12025550123")).toBe("+12025550123");
  });

  it("rejects implausible numbers", () => {
    expect(normalizePhone("123")).toBeNull();
    expect(normalizePhone("not-a-phone")).toBeNull();
    expect(normalizePhone("0171234567")).toBeNull(); /* 10 digits BD local — incomplete */
    expect(normalizePhone("+8801712345678901")).toBeNull(); /* 16 digits — too long */
    expect(normalizePhone("")).toBeNull();
  });
});

describe("isCanonicalPhone", () => {
  it("requires plus and 10-15 digits", () => {
    expect(isCanonicalPhone("+8801712345678")).toBe(true);
    expect(isCanonicalPhone("8801712345678")).toBe(false);
    expect(isCanonicalPhone("+8801712")).toBe(false);
  });
});

describe("samePhone", () => {
  it("treats equivalent formats as the same number", () => {
    expect(samePhone("01712345678", "+8801712345678")).toBe(true);
    expect(samePhone("880 1712 345 678", "01712345678")).toBe(true);
    expect(samePhone("+12025550123", "+12025550124")).toBe(false);
  });
});
