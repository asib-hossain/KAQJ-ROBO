import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Integration regression tests — retired-origin URL-smuggling variants
 * (security follow-up #2 to the OOFROBOT rename, 2026-12-26).
 *
 * Better Auth derives every trust anchor through WHATWG URL parsing:
 *   - the implicit baseURL anchor is pushed as
 *     `trustedOrigins.push(new URL(baseURL).origin)`
 *     (dist/context/helpers.mjs, getTrustedOrigins);
 *   - the Origin-header comparison is `pattern === getOrigin(url)`
 *     (dist/auth/trusted-origins.mjs, matchesOriginPattern).
 *
 * A retired-origin DENYLIST built on raw string comparison is therefore
 * bypassable: BETTER_AUTH_URL values such as
 * `https://kaqj-robo.vercel.app:443` (explicit default port) or
 * `https://kaqj-robo.vercel.app/anything` (path suffix) look different as
 * strings, but parse to the retired origin inside Better Auth — the retired
 * origin would re-enter as the implicitly trusted baseURL anchor. The same
 * applies to a stale VERCEL_URL and to unparseable values that would crash
 * `new URL(baseURL)` at request time.
 *
 * lib/auth/origins.ts now canonicalizes every candidate to its parsed origin
 * before any trust decision. These tests build the REAL Better Auth handler
 * (production-shaped: NODE_ENV=production, TEST marker removed pre-import so
 * better-auth's isTest() default does not skip origin checking) under each
 * smuggling variant and assert, at the handler level, that:
 *   1. the retired origin (in any variant) never becomes the baseURL — the
 *      canonical production origin is used instead;
 *   2. trustedOrigins is exactly the production origin — no variant strings,
 *      no retired origin, no localhost, no wildcards;
 *   3. sign-in from the retired origin is rejected with 403 INVALID_ORIGIN
 *      (proving better-auth's implicit baseURL trust cannot leak the retired
 *      domain back in through the variant either);
 *   4. sign-in from the canonical production origin still passes the origin
 *      check (401 = credential failure, not an origin rejection).
 *
 * Each variant builds its own auth instance in its own module registry
 * (vi.resetModules before the dynamic import) because lib/auth.ts resolves
 * the deployment origin policy at import time. Transactional email is mocked
 * in-process and every instance gets its own scratch database built from the
 * committed migrations (never production). This file is intentionally
 * separate from tests/integration/stale-base-url.test.ts (exact-string
 * variant) and tests/integration/trusted-origins.test.ts (canonical env).
 */

import type { Auth } from "@/lib/auth";

const { sendEmailMock } = vi.hoisted(() => ({ sendEmailMock: vi.fn() }));
vi.mock("@/lib/email/brevo", () => ({ sendEmail: sendEmailMock }));

interface AuthInstance {
  auth: Auth;
  scratch: import("@libsql/client").Client;
}

interface Variant {
  /** Short label used in test titles. */
  label: string;
  /** The environment under which the real Better Auth instance is built. */
  authEnv: { BETTER_AUTH_URL?: string; VERCEL_URL?: string };
}

const VARIANTS: Variant[] = [
  {
    label: "BETTER_AUTH_URL with an explicit default port (:443)",
    authEnv: { BETTER_AUTH_URL: "https://kaqj-robo.vercel.app:443" },
  },
  {
    label: "BETTER_AUTH_URL with a path suffix (/anything)",
    authEnv: { BETTER_AUTH_URL: "https://kaqj-robo.vercel.app/anything" },
  },
  {
    label: "stale VERCEL_URL (bare retired hostname, no BETTER_AUTH_URL)",
    authEnv: { VERCEL_URL: "kaqj-robo.vercel.app" },
  },
  {
    label: "unparseable BETTER_AUTH_URL (invalid URL)",
    authEnv: { BETTER_AUTH_URL: "not-a-valid-url" },
  },
];

/**
 * Builds a REAL Better Auth instance under a production-shaped environment
 * with the given deployment-URL variant applied.
 */
async function buildProductionAuth(variantEnv: Variant["authEnv"]): Promise<AuthInstance> {
  const { createScratchDatabase, TEST_SECRET } = await import("@/tests/helpers/scratch-db");
  const { dbPath, client } = await createScratchDatabase();

  /* Production shape: TEST removed BEFORE the auth module import so
   * better-auth's isTest() default resolves to false — origin checking
   * active, exactly as in a real production deployment. (NODE_ENV is typed
   * readonly by @types/node, hence the narrow cast.) */
  (process.env as { NODE_ENV?: string }).NODE_ENV = "production";
  delete process.env.TEST;
  process.env.DATABASE_URL = `file:${dbPath}`;
  process.env.BETTER_AUTH_SECRET = TEST_SECRET;
  if (variantEnv.BETTER_AUTH_URL === undefined) {
    delete process.env.BETTER_AUTH_URL;
  } else {
    process.env.BETTER_AUTH_URL = variantEnv.BETTER_AUTH_URL;
  }
  if (variantEnv.VERCEL_URL === undefined) {
    delete process.env.VERCEL_URL;
  } else {
    process.env.VERCEL_URL = variantEnv.VERCEL_URL;
  }
  delete process.env.ENABLE_GOOGLE_OAUTH;
  delete process.env.DATABASE_AUTH_TOKEN;

  sendEmailMock.mockImplementation(async () => ({ ok: true, messageId: "captured" }));

  /* Fresh module registry per variant: lib/auth.ts evaluates resolveBaseURL()
   * at import time, so each environment needs its own import to exercise its
   * own resolution (the vi.mock above survives resetModules). */
  vi.resetModules();
  const { getAuth } = await import("@/lib/auth");
  return { auth: getAuth(), scratch: client };
}

/** POST /api/auth/sign-in/email carrying an explicit browser Origin header. */
async function postSignInFromOrigin(instance: AuthInstance, origin: string): Promise<Response> {
  /* Fresh rate-limit bucket per attempt: the limiter is database-backed and
   * the test runtime has no client IP (shared bucket), so attempts would
   * otherwise throttle each other before the origin middleware decides. */
  await instance.scratch.execute("DELETE FROM rate_limits");
  return instance.auth.handler(
    new Request("https://oofrobot.vercel.app/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({ email: "nobody@example.com", password: "wrongpass1" }),
    }),
  );
}

const authOptions = (instance: AuthInstance): { baseURL?: string; trustedOrigins?: string[] } =>
  (instance.auth as unknown as {
    options?: { baseURL?: string; trustedOrigins?: string[] };
  }).options ?? {};

describe.each(VARIANTS)(
  "Better Auth handler — retired-origin smuggling blocked: $label",
  (variant) => {
    let instance: AuthInstance;

    beforeAll(async () => {
      instance = await buildProductionAuth(variant.authEnv);
    });

    it("the retired origin never becomes the baseURL: the production origin is used instead", () => {
      expect(authOptions(instance).baseURL).toBe("https://oofrobot.vercel.app");
    });

    it("trustedOrigins is exactly the production origin (no variant strings, no localhost)", () => {
      expect(authOptions(instance).trustedOrigins).toEqual(["https://oofrobot.vercel.app"]);
    });

    it("sign-in from the retired origin is rejected with 403 Invalid origin", async () => {
      const response = await postSignInFromOrigin(instance, "https://kaqj-robo.vercel.app");
      expect(response.status).toBe(403);
      const body = (await response.json().catch(() => ({}))) as {
        code?: string;
        message?: string;
      };
      expect(`${body.code ?? ""} ${body.message ?? ""}`).toMatch(/INVALID_ORIGIN|Invalid origin/i);
    });

    it("sign-in from the retired origin with an explicit default port is also rejected", async () => {
      /* Header-side cosmetic variant: getOrigin() normalizes :443 away, so
       * this origin is the retired one too — and must be rejected. */
      const response = await postSignInFromOrigin(instance, "https://kaqj-robo.vercel.app:443");
      expect(response.status).toBe(403);
    });

    it("sign-in from the production origin passes the origin check (401 credentials, not 403 origin)", async () => {
      const response = await postSignInFromOrigin(instance, "https://oofrobot.vercel.app");
      expect(response.status).toBe(401); /* generic invalid-credentials — origin middleware passed */
      const body = (await response.json().catch(() => ({}))) as { message?: string };
      expect(body.message ?? "").not.toMatch(/invalid origin/i);
    });

    it("localhost is not trusted in the production-shaped process", async () => {
      const response = await postSignInFromOrigin(instance, "http://localhost:3000");
      expect(response.status).toBe(403);
    });

    it("no trusted origin entry uses a wildcard pattern", () => {
      for (const origin of authOptions(instance).trustedOrigins ?? []) {
        expect(origin).not.toMatch(/[*?]/);
      }
    });
  },
);
