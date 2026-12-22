import { beforeEach, describe, expect, it } from "vitest";

/**
 * Google OAuth configuration integrity — Owner requirement: preserve Google
 * login and its verified-email policy while the OTP-only email verification
 * is active for email/password accounts.
 *
 * The real OAuth handshake needs live Google credentials and network access
 * (never available in CI by design), so this suite verifies the SERVER
 * CONFIGURATION the flow depends on, built from a fresh module instance with
 * the production environment variables enabled:
 * - the google social provider is registered with `requireEmailVerification`
 *   (D4 — a Google email is only accepted when Google reports it verified);
 * - account linking stays restricted to the trusted, verified google
 *   provider with no cross-email linking;
 * - the OTP-only email-verification policy coexists with it unchanged.
 */

let auth: import("@/lib/auth").Auth;

beforeEach(async () => {
  if (auth) return; /* Build once; this file runs in its own vitest worker. */

  const { createScratchDatabase, TEST_SECRET } = await import("@/tests/helpers/scratch-db");
  const { dbPath } = await createScratchDatabase();

  process.env.DATABASE_URL = `file:${dbPath}`;
  process.env.BETTER_AUTH_SECRET = TEST_SECRET;
  process.env.BETTER_AUTH_URL = "http://localhost:3000";
  delete process.env.DATABASE_AUTH_TOKEN;
  /* Production-style OAuth opt-in (D7) BEFORE the module is imported: the
   * googleEnabled flag is evaluated at module load. */
  process.env.ENABLE_GOOGLE_OAUTH = "true";
  process.env.GOOGLE_CLIENT_ID = "oauth-config-test-client-id";
  process.env.GOOGLE_CLIENT_SECRET = "oauth-config-test-client-secret";

  const { getAuth } = await import("@/lib/auth");
  auth = getAuth();
});

interface AuthOptions {
  socialProviders?: {
    google?: {
      clientId?: string;
      clientSecret?: string;
      requireEmailVerification?: boolean;
    };
  };
  account?: {
    accountLinking?: {
      enabled?: boolean;
      trustedProviders?: string[];
      allowDifferentEmails?: boolean;
    };
  };
  emailAndPassword?: { requireEmailVerification?: boolean };
  emailVerification?: { sendOnSignUp?: boolean; sendOnSignIn?: boolean; autoSignInAfterVerification?: boolean };
}

const options = (): AuthOptions =>
  (auth as unknown as { options: AuthOptions }).options;

describe("Google OAuth configuration integrity (OTP-only coexistence)", () => {
  it("registers the google provider with the verified-email policy (D4)", () => {
    const google = options().socialProviders?.google;
    expect(google).toBeDefined();
    expect(google?.clientId).toBe("oauth-config-test-client-id");
    expect(google?.clientSecret).toBe("oauth-config-test-client-secret");
    /* A Google email is only accepted when Google reports it verified —
     * the OAuth sign-in path keeps its own verification gate, untouched by
     * the OTP-only change on the email/password side. */
    expect(google?.requireEmailVerification).toBe(true);
  });

  it("keeps secure account linking: trusted google provider only, never across emails", () => {
    const linking = options().account?.accountLinking;
    expect(linking?.enabled).toBe(true);
    expect(linking?.trustedProviders).toEqual(["google"]);
    expect(linking?.allowDifferentEmails).toBe(false);
  });

  it("keeps the OTP-only email verification policy alongside OAuth", () => {
    const config = options();
    expect(config.emailAndPassword?.requireEmailVerification).toBe(true);
    expect(config.emailVerification?.sendOnSignUp).toBe(true);
    expect(config.emailVerification?.sendOnSignIn).toBe(true);
    expect(config.emailVerification?.autoSignInAfterVerification).toBe(true);
  });
});
