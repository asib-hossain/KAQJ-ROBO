import { describe, expect, it } from "vitest";

import {
  buildTrustedOrigins,
  LOCAL_DEVELOPMENT_ORIGIN,
  PRODUCTION_ORIGIN,
  resolveBaseURL,
  type OriginEnv,
} from "@/lib/auth/origins";

/**
 * Pure unit tests for the deployment origin policy (lib/auth/origins.ts).
 *
 * Regression anchor for the 2026-12-26 OOFROBOT rename: production moved
 * from https://kaqj-robo.vercel.app to https://oofrobot.vercel.app and the
 * hardcoded legacy origin left the new domain untrusted — every sign-in
 * POST failed with "[Better Auth]: Invalid origin". The behavior of the real
 * Better Auth handler is covered separately by
 * tests/integration/trusted-origins.test.ts.
 */

/** Builds an explicit env object (never reads the real process.env). */
const env = (overrides: Partial<OriginEnv>): OriginEnv => overrides;

describe("resolveBaseURL", () => {
  it("BETTER_AUTH_URL wins and trailing slashes are stripped", () => {
    expect(resolveBaseURL(env({ BETTER_AUTH_URL: "https://oofrobot.vercel.app/" }))).toBe(
      "https://oofrobot.vercel.app",
    );
  });

  it("VERCEL_URL becomes an HTTPS origin when BETTER_AUTH_URL is unset (previews)", () => {
    expect(resolveBaseURL(env({ VERCEL_URL: "oofrobot-git-fix.vercel.app" }))).toBe(
      "https://oofrobot-git-fix.vercel.app",
    );
  });

  it("falls back to localhost when no deployment variable is set (local dev)", () => {
    expect(resolveBaseURL(env({}))).toBe("http://localhost:3000");
  });
});

describe("buildTrustedOrigins", () => {
  it("PRODUCTION_ORIGIN is exactly the new OOFROBOT domain (one word, no variants)", () => {
    expect(PRODUCTION_ORIGIN).toBe("https://oofrobot.vercel.app");
  });

  it("always trusts the canonical production origin — even when BETTER_AUTH_URL is stale", () => {
    /* Simulates the transitional state: the Vercel env still carries the
     * pre-rename domain as BETTER_AUTH_URL. The explicit production entry
     * must keep sign-in working on the new domain regardless. */
    const origins = buildTrustedOrigins(
      "https://stale-example.vercel.app",
      env({ NODE_ENV: "production" }),
    );
    expect(origins).toContain("https://oofrobot.vercel.app");
    expect(origins).toContain("https://stale-example.vercel.app");
  });

  it("canonical production config collapses to exactly the production origin (base URL matches)", () => {
    const origins = buildTrustedOrigins(
      "https://oofrobot.vercel.app",
      env({ NODE_ENV: "production" }),
    );
    expect(origins).toEqual(["https://oofrobot.vercel.app"]);
  });

  it("localhost is trusted only OUTSIDE production builds", () => {
    expect(
      buildTrustedOrigins("https://oofrobot.vercel.app", env({ NODE_ENV: "production" })),
    ).not.toContain(LOCAL_DEVELOPMENT_ORIGIN);
    expect(
      buildTrustedOrigins("https://oofrobot.vercel.app", env({ NODE_ENV: "development" })),
    ).toContain(LOCAL_DEVELOPMENT_ORIGIN);
    /* NODE_ENV unset (e.g. vitest's default "test", or ad-hoc scripts). */
    expect(buildTrustedOrigins("https://oofrobot.vercel.app", env({}))).toContain(
      LOCAL_DEVELOPMENT_ORIGIN,
    );
  });

  it("entries are exact origins — no wildcard patterns, no arbitrary hosts", () => {
    /* A stale base URL produces exactly two entries: itself + production. */
    const origins = buildTrustedOrigins(
      "https://stale-example.vercel.app",
      env({ NODE_ENV: "production" }),
    );
    for (const origin of origins) {
      expect(origin).toMatch(/^https?:\/\/[^*?]+$/);
      expect(origin).not.toContain("*");
    }
    expect(origins).not.toContain("https://attacker.example.com");
    expect(origins).toHaveLength(2); /* stale baseURL + production origin */
  });
});
