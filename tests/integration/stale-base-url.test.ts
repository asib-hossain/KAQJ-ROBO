import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Integration regression tests for the stale-env security follow-up to the
 * OOFROBOT rename (2026-12-26).
 *
 * Better Auth implicitly trusts the origin of its `baseURL` option
 * (dist/context/helpers.mjs getTrustedOrigins() pushes the baseURL origin
 * into the effective allowlist BEFORE any trustedOrigins entry), so a
 * production environment that STILL carries the retired
 * https://kaqj-robo.vercel.app domain in BETTER_AUTH_URL would keep that
 * retired origin trusted through the baseURL alone — even if the
 * trustedOrigins array itself is clean. These tests run the REAL Better Auth
 * handler in exactly that transitional state (NODE_ENV=production,
 * BETTER_AUTH_URL=https://kaqj-robo.vercel.app, no VERCEL_URL) and assert:
 *   1. the retired domain never becomes the baseURL (the canonical
 *      production origin is used instead — never localhost);
 *   2. the retired origin is NOT trusted: sign-in from it gets 403
 *      INVALID_ORIGIN (proves better-auth's implicit baseURL trust cannot
 *      leak the retired domain back in either);
 *   3. the canonical production origin still passes the origin check (401 =
 *      credential failure, not an origin rejection);
 *   4. localhost is not trusted in this production-shaped process either.
 *
 * The production config sets no advanced.disableOriginCheck, so better-auth
 * decides via its isTest() default (NODE_ENV "test" or a truthy TEST
 * variable — vitest sets TEST=true). Before the auth module is imported, the
 * environment below is made production-shaped: NODE_ENV=production and the
 * TEST marker removed. That yields exactly the production validation path:
 * origin checking active, no implicit skip.
 *
 * Transactional email is mocked in-process: no SMTP relay, no credentials,
 * no network access, and the scratch database is built from the committed
 * migrations (never production). This file is intentionally separate from
 * tests/integration/trusted-origins.test.ts: each vitest file gets its own
 * module registry, so this one can build the auth instance under the stale
 * BETTER_AUTH_URL without affecting the canonical-env suite.
 */

import type { Auth } from "@/lib/auth";

const { sendEmailMock } = vi.hoisted(() => ({ sendEmailMock: vi.fn() }));
vi.mock("@/lib/email/brevo", () => ({ sendEmail: sendEmailMock }));

let auth: Auth = null as unknown as Auth;
let scratch: import("@libsql/client").Client;

beforeEach(async () => {
  if (auth) return; /* Setup runs once per process; tests share the scratch DB. */

  const { createScratchDatabase, TEST_SECRET } = await import("@/tests/helpers/scratch-db");
  const { dbPath, client } = await createScratchDatabase();
  scratch = client;

  /* The exact transitional misconfiguration this PR defends against: the
   * Vercel BETTER_AUTH_URL variable was not updated after the rename and
   * still carries the retired KAQJ domain. NODE_ENV is forced to production
   * and TEST removed BEFORE the auth module import so better-auth's isTest()
   * default resolves to false — the same state a real production deployment
   * has. (NODE_ENV is typed readonly by @types/node, hence the narrow cast.) */
  (process.env as { NODE_ENV?: string }).NODE_ENV = "production";
  delete process.env.TEST;
  process.env.DATABASE_URL = `file:${dbPath}`;
  process.env.BETTER_AUTH_SECRET = TEST_SECRET;
  process.env.BETTER_AUTH_URL = "https://kaqj-robo.vercel.app";
  delete process.env.VERCEL_URL;
  delete process.env.ENABLE_GOOGLE_OAUTH;
  delete process.env.DATABASE_AUTH_TOKEN;

  sendEmailMock.mockImplementation(async () => ({ ok: true, messageId: "captured" }));

  const { getAuth } = await import("@/lib/auth");
  auth = getAuth();
});

/** POST /api/auth/sign-in/email carrying an explicit browser Origin header. */
async function postSignInFromOrigin(origin: string): Promise<Response> {
  /* Fresh rate-limit bucket per attempt: the limiter is database-backed and
   * the test runtime has no client IP (shared bucket), so attempts would
   * otherwise throttle each other before the origin middleware decides. */
  await scratch.execute("DELETE FROM rate_limits");
  return auth.handler(
    new Request("https://oofrobot.vercel.app/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({ email: "nobody@example.com", password: "wrongpass1" }),
    }),
  );
}

const authOptions = (): { baseURL?: string; trustedOrigins?: string[] } =>
  (auth as unknown as {
    options?: { baseURL?: string; trustedOrigins?: string[] };
  }).options ?? {};

describe("Better Auth — stale BETTER_AUTH_URL regression (retired origin excluded)", () => {
  it("the retired domain never becomes the baseURL: the production origin is used instead", () => {
    expect(authOptions().baseURL).toBe("https://oofrobot.vercel.app");
  });

  it("the trustedOrigins array contains exactly the production origin (no retired origin, no localhost)", () => {
    expect(authOptions().trustedOrigins).toEqual(["https://oofrobot.vercel.app"]);
  });

  it("sign-in from the retired origin is rejected with 403 Invalid origin", async () => {
    const response = await postSignInFromOrigin("https://kaqj-robo.vercel.app");
    expect(response.status).toBe(403);
    const body = (await response.json().catch(() => ({}))) as {
      code?: string;
      message?: string;
    };
    expect(`${body.code ?? ""} ${body.message ?? ""}`).toMatch(/INVALID_ORIGIN|Invalid origin/i);
  });

  it("sign-in from the production origin still passes the origin check (401 credentials, not 403 origin)", async () => {
    const response = await postSignInFromOrigin("https://oofrobot.vercel.app");
    expect(response.status).toBe(401); /* generic invalid-credentials — origin middleware passed */
    const body = (await response.json().catch(() => ({}))) as { message?: string };
    expect(body.message ?? "").not.toMatch(/invalid origin/i);
  });

  it("localhost is not trusted in the production-shaped stale-env process", async () => {
    const response = await postSignInFromOrigin("http://localhost:3000");
    expect(response.status).toBe(403);
  });

  it("no trusted origin entry uses a wildcard pattern", () => {
    for (const origin of authOptions().trustedOrigins ?? []) {
      expect(origin).not.toMatch(/[*?]/);
    }
  });
});
