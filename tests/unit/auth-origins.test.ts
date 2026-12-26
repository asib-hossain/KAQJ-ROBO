import { describe, expect, it } from "vitest";

import {
  buildTrustedOrigins,
  isRetiredOrigin,
  LOCAL_DEVELOPMENT_ORIGIN,
  PRODUCTION_ORIGIN,
  RETIRED_ORIGINS,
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

describe("retired-origin exclusion — stale BETTER_AUTH_URL regression", () => {
  /**
   * Better Auth implicitly trusts the origin of its `baseURL` option
   * (dist/context/helpers.mjs getTrustedOrigins() pushes it into the
   * effective allowlist before any trustedOrigins entry), so a production
   * environment that still carries the retired https://kaqj-robo.vercel.app
   * domain in BETTER_AUTH_URL must be dropped at resolveBaseURL — a clean
   * array alone would not untrust it. These tests anchor that guarantee.
   */

  it("RETIRED_ORIGINS contains exactly the pre-rename KAQJ domain", () => {
    expect(RETIRED_ORIGINS).toEqual(["https://kaqj-robo.vercel.app"]);
    expect(isRetiredOrigin("https://kaqj-robo.vercel.app")).toBe(true);
  });

  it("resolveBaseURL skips a stale BETTER_AUTH_URL pointing at the retired domain (falls through to VERCEL_URL)", () => {
    expect(
      resolveBaseURL(
        env({
          BETTER_AUTH_URL: "https://kaqj-robo.vercel.app",
          VERCEL_URL: "oofrobot-git-fix.vercel.app",
        }),
      ),
    ).toBe("https://oofrobot-git-fix.vercel.app");
  });

  it("resolveBaseURL never returns localhost as baseURL in a production build when the env still points at the retired domain", () => {
    /* Better Auth would implicitly trust whatever baseURL is handed over, so
     * the production fallback is the canonical production origin — never a
     * localhost trust anchor. */
    expect(
      resolveBaseURL(
        env({
          BETTER_AUTH_URL: "https://kaqj-robo.vercel.app",
          NODE_ENV: "production",
        }),
      ),
    ).toBe("https://oofrobot.vercel.app");
  });

  it("resolveBaseURL keeps the localhost fallback outside production builds", () => {
    expect(
      resolveBaseURL(
        env({
          BETTER_AUTH_URL: "https://kaqj-robo.vercel.app",
          NODE_ENV: "development",
        }),
      ),
    ).toBe("http://localhost:3000");
  });

  it("the retired domain is matched exactly: trailing slashes and case cannot smuggle it back in", () => {
    expect(
      resolveBaseURL(
        env({
          BETTER_AUTH_URL: "https://kaqj-robo.vercel.app/",
          VERCEL_URL: "preview-oofrobot.vercel.app",
        }),
      ),
    ).toBe("https://preview-oofrobot.vercel.app");
    expect(isRetiredOrigin("HTTPS://KAQJ-ROBO.VERCEL.APP")).toBe(true);
    /* Similar-looking origins must NOT be denied: exact match only. */
    expect(isRetiredOrigin("https://kaqj-robo.vercel.app.evil.example")).toBe(false);
    expect(isRetiredOrigin("https://oofrobot.vercel.app")).toBe(false);
  });

  it("buildTrustedOrigins drops the retired domain even when handed in as baseURL directly", () => {
    const origins = buildTrustedOrigins(
      "https://kaqj-robo.vercel.app",
      env({ NODE_ENV: "production" }),
    );
    expect(origins).toEqual(["https://oofrobot.vercel.app"]);
    expect(origins).not.toContain("https://kaqj-robo.vercel.app");
  });

  it("buildTrustedOrigins keeps legitimate Vercel preview origins while dropping the retired one", () => {
    const origins = buildTrustedOrigins(
      "https://oofrobot-git-fix.vercel.app",
      env({ NODE_ENV: "production" }),
    );
    expect(origins).toContain("https://oofrobot-git-fix.vercel.app");
    expect(origins).toContain("https://oofrobot.vercel.app");
    expect(origins).not.toContain("https://kaqj-robo.vercel.app");
    expect(origins).toHaveLength(2);
  });
});

describe("isRetiredOrigin — canonical URL-parsed origin matching (no cosmetic bypass)", () => {
  /**
   * Security follow-up #2: Better Auth derives every trust anchor through
   * WHATWG URL parsing — the implicit baseURL anchor is
   * `trustedOrigins.push(new URL(baseURL).origin)`
   * (dist/context/helpers.mjs getTrustedOrigins) and the Origin-header
   * comparison is `pattern === getOrigin(url)`
   * (dist/auth/trusted-origins.mjs matchesOriginPattern). A denylist built
   * on raw string comparison is therefore bypassable: BETTER_AUTH_URL
   * values like `https://kaqj-robo.vercel.app:443` or
   * `https://kaqj-robo.vercel.app/anything` look different as strings but
   * parse to the retired origin inside Better Auth, so the retired origin
   * would re-enter as the implicitly trusted baseURL origin. These tests
   * anchor the canonical-parsed-origin matching in isRetiredOrigin.
   */

  it("an explicit default port (:443) is the same origin as the retired one", () => {
    expect(isRetiredOrigin("https://kaqj-robo.vercel.app:443")).toBe(true);
  });

  it("a path suffix is not part of the origin: /anything still names the retired origin", () => {
    expect(isRetiredOrigin("https://kaqj-robo.vercel.app/anything")).toBe(true);
    expect(isRetiredOrigin("https://kaqj-robo.vercel.app/deep/nested/path")).toBe(true);
  });

  it("query strings and fragments are ignored (origin has neither)", () => {
    expect(isRetiredOrigin("https://kaqj-robo.vercel.app?next=/sign-in")).toBe(true);
    expect(isRetiredOrigin("https://kaqj-robo.vercel.app#fragment")).toBe(true);
    expect(isRetiredOrigin("https://kaqj-robo.vercel.app/path?query=1#frag")).toBe(true);
  });

  it("case, whitespace and slash cosmetics cannot smuggle the retired origin in", () => {
    expect(isRetiredOrigin("HTTPS://KAQJ-ROBO.VERCEL.APP:443/")).toBe(true);
    expect(isRetiredOrigin("  https://KAQJ-robo.vercel.app  ")).toBe(true);
    expect(isRetiredOrigin("https://kaqj-robo.vercel.app///")).toBe(true);
  });

  it("a bare hostname (VERCEL_URL form) is recognized as the retired origin", () => {
    expect(isRetiredOrigin("kaqj-robo.vercel.app")).toBe(true);
    expect(isRetiredOrigin("KAQJ-ROBO.VERCEL.APP")).toBe(true);
    expect(isRetiredOrigin("kaqj-robo.vercel.app:443")).toBe(true);
  });

  it("a fully-qualified-domain trailing dot names the same host", () => {
    expect(isRetiredOrigin("https://kaqj-robo.vercel.app.")).toBe(true);
  });

  it("userinfo smuggling still resolves to the retired host", () => {
    /* evil.example@kaqj-robo.vercel.app — the HOST is the retired origin. */
    expect(isRetiredOrigin("https://evil.example@kaqj-robo.vercel.app")).toBe(true);
  });

  it("similar-looking domains and other origins are NOT blocked (exact canonical origin only)", () => {
    /* Lookalike hosts must never be denied: exact parsed-origin match only. */
    expect(isRetiredOrigin("https://kaqj-robo.vercel.app.evil.example")).toBe(false);
    expect(isRetiredOrigin("https://evil-kaqj-robo.vercel.app")).toBe(false);
    expect(isRetiredOrigin("https://kaqj-robo.vercel.app.evil.example/anything")).toBe(false);
    expect(isRetiredOrigin("https://oofrobot.vercel.app")).toBe(false);
    /* The retired host as USERINFO with an attacker host is a genuinely
     * different origin (host: evil.example) and must not be blocked. */
    expect(isRetiredOrigin("https://kaqj-robo.vercel.app@evil.example")).toBe(false);
    /* A non-default port is a genuinely different origin (URL spec), and the
     * retired origin was https — http:// is a distinct origin too. Widening
     * the denylist to either is an explicit trust decision, never an
     * inference (requirement: no over-blocking). */
    expect(isRetiredOrigin("https://kaqj-robo.vercel.app:8443")).toBe(false);
    expect(isRetiredOrigin("http://kaqj-robo.vercel.app")).toBe(false);
  });

  it("unparseable input is simply not the retired origin (invalid values are handled by resolveBaseURL/buildTrustedOrigins)", () => {
    expect(isRetiredOrigin("")).toBe(false);
    expect(isRetiredOrigin("not a url!!")).toBe(false);
    expect(isRetiredOrigin("https://")).toBe(false);
  });
});

describe("invalid deployment URLs never become trust anchors", () => {
  /**
   * Security follow-up #2, requirement 5: an unparseable or non-HTTP value
   * in BETTER_AUTH_URL or VERCEL_URL must be skipped exactly like a retired
   * one. It must never reach Better Auth as baseURL (whose origin is ALWAYS
   * implicitly trusted, and whose `new URL(baseURL).origin` would throw at
   * request time) nor appear in trustedOrigins.
   */

  it("resolveBaseURL skips an unparseable or non-HTTP BETTER_AUTH_URL and falls back safely", () => {
    expect(
      resolveBaseURL(env({ BETTER_AUTH_URL: "not-a-url", NODE_ENV: "production" })),
    ).toBe(PRODUCTION_ORIGIN);
    expect(resolveBaseURL(env({ BETTER_AUTH_URL: "https://", NODE_ENV: "development" }))).toBe(
      LOCAL_DEVELOPMENT_ORIGIN,
    );
    expect(
      resolveBaseURL(env({ BETTER_AUTH_URL: "javascript:alert(1)", NODE_ENV: "development" })),
    ).toBe(LOCAL_DEVELOPMENT_ORIGIN);
  });

  it("resolveBaseURL skips an unparseable VERCEL_URL and keeps a valid one working", () => {
    expect(
      resolveBaseURL(
        env({ BETTER_AUTH_URL: "https://", VERCEL_URL: "not a host!!", NODE_ENV: "production" }),
      ),
    ).toBe(PRODUCTION_ORIGIN);
    expect(
      resolveBaseURL(
        env({ BETTER_AUTH_URL: "https://", VERCEL_URL: "oofrobot-git-fix.vercel.app" }),
      ),
    ).toBe("https://oofrobot-git-fix.vercel.app");
  });

  it("resolveBaseURL skips a retired VERCEL_URL in canonical and cosmetic forms (BETTER_AUTH_URL + VERCEL_URL both covered)", () => {
    expect(resolveBaseURL(env({ VERCEL_URL: "kaqj-robo.vercel.app", NODE_ENV: "production" }))).toBe(
      PRODUCTION_ORIGIN,
    );
    /* An explicit default port on a bare VERCEL_URL host is the same origin. */
    expect(resolveBaseURL(env({ VERCEL_URL: "kaqj-robo.vercel.app:443" }))).toBe(
      LOCAL_DEVELOPMENT_ORIGIN,
    );
    /* A path suffix on a bare VERCEL_URL host is still the retired origin. */
    expect(resolveBaseURL(env({ VERCEL_URL: "kaqj-robo.vercel.app/anything" }))).toBe(
      LOCAL_DEVELOPMENT_ORIGIN,
    );
  });

  it("buildTrustedOrigins drops an invalid baseURL instead of trusting it", () => {
    expect(buildTrustedOrigins("not-a-url", env({ NODE_ENV: "production" }))).toEqual([
      PRODUCTION_ORIGIN,
    ]);
    expect(buildTrustedOrigins("", env({ NODE_ENV: "production" }))).toEqual([PRODUCTION_ORIGIN]);
    expect(buildTrustedOrigins("javascript:alert(1)", env({ NODE_ENV: "production" }))).toEqual([
      PRODUCTION_ORIGIN,
    ]);
    expect(buildTrustedOrigins("https://", env({ NODE_ENV: "production" }))).toEqual([
      PRODUCTION_ORIGIN,
    ]);
  });

  it("buildTrustedOrigins drops URL-cosmetic variants of the retired origin handed in as baseURL", () => {
    /* Port, path, query and userinfo variants all parse to the retired
     * origin — none may survive into the allowlist Better Auth receives. */
    expect(
      buildTrustedOrigins("https://kaqj-robo.vercel.app:443", env({ NODE_ENV: "production" })),
    ).toEqual([PRODUCTION_ORIGIN]);
    expect(
      buildTrustedOrigins("https://kaqj-robo.vercel.app/anything", env({ NODE_ENV: "production" })),
    ).toEqual([PRODUCTION_ORIGIN]);
    expect(
      buildTrustedOrigins(
        "https://kaqj-robo.vercel.app?next=/sign-in",
        env({ NODE_ENV: "production" }),
      ),
    ).toEqual([PRODUCTION_ORIGIN]);
    expect(
      buildTrustedOrigins(
        "https://evil.example@kaqj-robo.vercel.app",
        env({ NODE_ENV: "production" }),
      ),
    ).toEqual([PRODUCTION_ORIGIN]);
  });

  it("buildTrustedOrigins canonicalizes legitimate entries to origin-shaped strings", () => {
    /* A valid baseURL with cosmetics is normalized to the exact string form
     * Better Auth's middleware compares against (`pattern === getOrigin(url)`). */
    expect(
      buildTrustedOrigins("https://preview-oofrobot.vercel.app/", env({ NODE_ENV: "production" })),
    ).toEqual(["https://preview-oofrobot.vercel.app", PRODUCTION_ORIGIN]);
    expect(
      buildTrustedOrigins(
        "HTTPS://PREVIEW-OOFROBOT.VERCEL.APP/",
        env({ NODE_ENV: "production" }),
      ),
    ).toEqual(["https://preview-oofrobot.vercel.app", PRODUCTION_ORIGIN]);
  });
});
