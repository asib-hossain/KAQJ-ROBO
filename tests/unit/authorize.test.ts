import { describe, expect, it } from "vitest";

import { resolveOwnerAccess } from "@/lib/auth/authorize";
import { isSafeRedirectPath } from "@/lib/auth/paths";

describe("resolveOwnerAccess (T11/T12/T14 decision core)", () => {
  it("denies unauthenticated requests with 401", () => {
    const decision = resolveOwnerAccess({ authenticated: false });
    expect(decision).toEqual({ allow: false, status: 401, code: "authentication_required" });
  });

  it("denies authenticated customers with 403 forbidden", () => {
    const decision = resolveOwnerAccess({ authenticated: true, userId: "u1", role: "customer" });
    expect(decision).toEqual({ allow: false, status: 403, code: "forbidden" });
  });

  it("denies sessions with an unknown/missing role", () => {
    const decision = resolveOwnerAccess({ authenticated: true, userId: "u1", role: null });
    expect(decision).toEqual({ allow: false, status: 403, code: "forbidden" });
  });

  it("denies banned owners with 403 account_suspended", () => {
    const decision = resolveOwnerAccess({
      authenticated: true,
      userId: "u1",
      role: "owner",
      banned: true,
    });
    expect(decision).toEqual({ allow: false, status: 403, code: "account_suspended" });
  });

  it("allows owners whose ban has expired", () => {
    const decision = resolveOwnerAccess({
      authenticated: true,
      userId: "u1",
      role: "owner",
      banned: true,
      banExpires: new Date(Date.now() - 60_000),
    });
    expect(decision.allow).toBe(true);
  });

  it("allows authenticated owners", () => {
    const decision = resolveOwnerAccess({ authenticated: true, userId: "u1", role: "owner" });
    expect(decision).toEqual({ allow: true, userId: "u1" });
  });

  it("never allows an 'admin' role value (not in the schema)", () => {
    const decision = resolveOwnerAccess({ authenticated: true, userId: "u1", role: "admin" });
    expect(decision).toEqual({ allow: false, status: 403, code: "forbidden" });
  });
});

describe("isSafeRedirectPath (?next= validation, flows F2/F7)", () => {
  it("accepts same-origin paths", () => {
    expect(isSafeRedirectPath("/en/dashboard")).toBe(true);
    expect(isSafeRedirectPath("/bn")).toBe(true);
    expect(isSafeRedirectPath("/dashboard?a=1")).toBe(true);
  });

  it("rejects absolute URLs and protocol-relative redirects", () => {
    expect(isSafeRedirectPath("https://evil.example.com")).toBe(false);
    expect(isSafeRedirectPath("//evil.example.com")).toBe(false);
    expect(isSafeRedirectPath("http://evil.example.com")).toBe(false);
  });

  it("rejects backslash tricks", () => {
    expect(isSafeRedirectPath("/\\evil.example.com")).toBe(false);
    expect(isSafeRedirectPath("/dashboard\\\\evil")).toBe(false);
  });

  it("rejects empty and non-path values", () => {
    expect(isSafeRedirectPath("")).toBe(false);
    expect(isSafeRedirectPath(undefined)).toBe(false);
    expect(isSafeRedirectPath(null)).toBe(false);
    expect(isSafeRedirectPath("dashboard")).toBe(false);
  });
});
