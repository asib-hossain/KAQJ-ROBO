import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Integration regression tests for the OOFROBOT production-origin rename
 * (2026-12-26).
 *
 * Production incident: POST /api/auth/sign-in/email from the browser origin
 * https://oofrobot.vercel.app was rejected with
 * "[Better Auth]: Invalid origin: https://oofrobot.vercel.app" because the
 * trusted-origin list still hardcoded the retired kaqj-robo.vercel.app
 * domain. These tests run the REAL Better Auth handler against a scratch
 * file database in a production-shaped environment (NODE_ENV=production,
 * HTTPS production base URL) and assert:
 *   1. the new production origin is explicitly configured AND accepted;
 *   2. an untrusted origin is still rejected with 403 INVALID_ORIGIN;
 *   3. localhost is NOT trusted in a production build;
 *   4. the retired kaqj-robo.vercel.app origin is NOT trusted.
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
 * migrations (never production).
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

  /* Production shape: HTTPS production base URL + production build flags.
   * TEST is removed BEFORE the auth module is imported so better-auth's
   * isTest() default (which would skip origin checking under a test runner)
   * resolves to false — the same state a real production deployment has.
   * (NODE_ENV is typed readonly by @types/node, hence the narrow cast.) */
  (process.env as { NODE_ENV?: string }).NODE_ENV = "production";
  delete process.env.TEST;
  process.env.DATABASE_URL = `file:${dbPath}`;
  process.env.BETTER_AUTH_SECRET = TEST_SECRET;
  process.env.BETTER_AUTH_URL = "https://oofrobot.vercel.app";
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

const trustedOriginsOption = (): string[] => {
  const options = (auth as unknown as {
    options?: { trustedOrigins?: string[] };
  }).options;
  return options?.trustedOrigins ?? [];
};

describe("Better Auth trusted origins — production regression", () => {
  it("the OOFROBOT production origin is explicitly configured as trusted", () => {
    expect(trustedOriginsOption()).toContain("https://oofrobot.vercel.app");
  });

  it("the new production origin is accepted: sign-in fails on credentials (401), NOT on origin (403)", async () => {
    const response = await postSignInFromOrigin("https://oofrobot.vercel.app");
    expect(response.status).toBe(401); /* generic invalid-credentials — origin middleware passed */
    const body = (await response.json().catch(() => ({}))) as { message?: string };
    expect(body.message ?? "").not.toMatch(/invalid origin/i);
  });

  it("an untrusted origin is still rejected with 403 Invalid origin", async () => {
    const response = await postSignInFromOrigin("https://attacker.example.com");
    expect(response.status).toBe(403);
    const body = (await response.json().catch(() => ({}))) as {
      code?: string;
      message?: string;
    };
    expect(`${body.code ?? ""} ${body.message ?? ""}`).toMatch(/INVALID_ORIGIN|Invalid origin/i);
  });

  it("localhost is NOT trusted in a production build", () => {
    expect(trustedOriginsOption()).not.toContain("http://localhost:3000");
    expect(trustedOriginsOption()).not.toContain("http://localhost:3001");
  });

  it("the retired kaqj-robo.vercel.app origin is NOT trusted", async () => {
    const response = await postSignInFromOrigin("https://kaqj-robo.vercel.app");
    expect(response.status).toBe(403);
  });

  it("no trusted origin entry uses a wildcard pattern", () => {
    for (const origin of trustedOriginsOption()) {
      expect(origin).not.toMatch(/[*?]/);
    }
  });
});
