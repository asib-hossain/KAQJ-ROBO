import { describe, expect, it } from "vitest";

import { isSafeRedirectPath, toSafeInternalDestination } from "@/lib/auth/paths";

/**
 * Redirect hardening — allowlist for `?next=` destinations. The audit found
 * that externally supplied values such as `next=/deshboard` pass the
 * same-origin gate; the allowlist narrows post-login / post-verification
 * redirects to the app's real protected routes only.
 */
describe("toSafeInternalDestination (?next= allowlist hardening)", () => {
  it("accepts exactly the three real internal destinations, locale-less", () => {
    expect(toSafeInternalDestination("/dashboard")).toBe("/dashboard");
    expect(toSafeInternalDestination("/admin")).toBe("/admin");
    expect(toSafeInternalDestination("/complete-profile")).toBe("/complete-profile");
  });

  it("normalizes a valid leading locale segment (page guards emit /{locale}/…)", () => {
    expect(toSafeInternalDestination("/en/dashboard")).toBe("/dashboard");
    expect(toSafeInternalDestination("/bn/dashboard")).toBe("/dashboard");
    expect(toSafeInternalDestination("/en/admin")).toBe("/admin");
    expect(toSafeInternalDestination("/bn/complete-profile")).toBe("/complete-profile");
  });

  it("composes back to the locale-prefixed route the forms build", () => {
    /* login-form / verify-email-form do: `/${locale}${destination ?? "/dashboard"}` */
    const destination = toSafeInternalDestination("/en/dashboard");
    expect(`/${"en"}${destination ?? "/dashboard"}`).toBe("/en/dashboard");
  });

  it("drops query and hash fragments", () => {
    expect(toSafeInternalDestination("/dashboard?tab=1")).toBe("/dashboard");
    expect(toSafeInternalDestination("/admin#section")).toBe("/admin");
    expect(toSafeInternalDestination("/en/dashboard?x=/evil")).toBe("/dashboard");
  });

  it("rejects mistyped or unknown destinations such as /deshboard (audit finding)", () => {
    expect(toSafeInternalDestination("/deshboard")).toBeUndefined();
    expect(toSafeInternalDestination("/en/deshboard")).toBeUndefined();
    expect(toSafeInternalDestination("/deshboard?next=x")).toBeUndefined();
    expect(toSafeInternalDestination("/dashboards")).toBeUndefined();
    expect(toSafeInternalDestination("/dashboard/extra")).toBeUndefined();
    expect(toSafeInternalDestination("/dashboard/../admin")).toBeUndefined();
    expect(toSafeInternalDestination("/dashboard/")).toBeUndefined();
  });

  it("rejects non-internal, non-path and empty values", () => {
    expect(toSafeInternalDestination("//evil.example.com")).toBeUndefined();
    expect(toSafeInternalDestination("https://evil.example.com")).toBeUndefined();
    expect(toSafeInternalDestination("http://evil.example.com")).toBeUndefined();
    expect(toSafeInternalDestination("/\\evil.example.com")).toBeUndefined();
    expect(toSafeInternalDestination("/en")).toBeUndefined();
    expect(toSafeInternalDestination("/")).toBeUndefined();
    expect(toSafeInternalDestination("/technology")).toBeUndefined();
    expect(toSafeInternalDestination("dashboard")).toBeUndefined();
    expect(toSafeInternalDestination("")).toBeUndefined();
    expect(toSafeInternalDestination(undefined)).toBeUndefined();
    expect(toSafeInternalDestination(null)).toBeUndefined();
  });

  it("leaves the underlying same-origin gate byte-identical", () => {
    expect(isSafeRedirectPath("/en/dashboard")).toBe(true);
    expect(isSafeRedirectPath("/dashboard?a=1")).toBe(true);
    expect(isSafeRedirectPath("//evil.example.com")).toBe(false);
    expect(isSafeRedirectPath("https://evil.example.com")).toBe(false);
    expect(isSafeRedirectPath("/\\evil.example.com")).toBe(false);
    expect(isSafeRedirectPath("dashboard")).toBe(false);
  });
});
