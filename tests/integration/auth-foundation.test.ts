import { createHmac } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * M1 integration suite — runs the real Better Auth server API against a
 * scratch file database built from the committed migrations (never
 * production). The transactional email module (`@/lib/email/brevo`) is
 * mocked in-process, so verification/reset links can be captured for
 * assertions with no SMTP relay, no credentials and no network access.
 */

import type { Auth } from "@/lib/auth";

const { sendEmailMock } = vi.hoisted(() => ({ sendEmailMock: vi.fn() }));
vi.mock("@/lib/email/brevo", () => ({ sendEmail: sendEmailMock }));

let auth: Auth = null as unknown as Auth;
let getAuth: (typeof import("@/lib/auth"))["getAuth"];
let scratch: import("@libsql/client").Client;
let testSecret: string;

interface CapturedEmail {
  subject: string;
  html: string;
  text: string;
}

const capturedEmails: CapturedEmail[] = [];

/* Verification tokens are JWTs carried in ?token=; reset tokens appear as a
 * /reset-password/<token> path segment. Both are extracted for assertions.
 * (Registration verification emails no longer carry links — the OTP-only
 * policy renders only the 6-digit code — so token extraction remains in use
 * for the password-reset flow below.) */
function extractTokens(html: string): string[] {
  const query = [...html.matchAll(/token=([^&"'<> ]+)/g)].map((m) => m[1]);
  const path = [...html.matchAll(/\/reset-password\/([A-Za-z0-9_-]+)/g)].map((m) => m[1]);
  return [...query, ...path];
}

/* The registration verification email renders the code in a stable attribute. */
function extractCode(html: string): string {
  const match = html.match(/data-verification-code="(\d{6})"/);
  return match?.[1] ?? "";
}

/** Crafts a validly-signed but expired verification JWT (same HS256 scheme). */
function expiredVerificationJwt(email: string, userId: string): string {
  const b64url = (input: Buffer | string) =>
    Buffer.from(input).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const now = Math.floor(Date.now() / 1000);
  const payload = b64url(
    JSON.stringify({ email, userId, iat: now - 60, exp: now - 30 }),
  );
  const signature = b64url(createHmac("sha256", testSecret).update(`${header}.${payload}`).digest());
  return `${header}.${payload}.${signature}`;
}

beforeEach(async () => {
  if (auth) return; /* Setup runs once per process; tests share the scratch DB. */

  const { createScratchDatabase, TEST_SECRET } = await import("@/tests/helpers/scratch-db");
  const { dbPath, client } = await createScratchDatabase();
  scratch = client;
  testSecret = TEST_SECRET;

  process.env.DATABASE_URL = `file:${dbPath}`;
  process.env.BETTER_AUTH_SECRET = TEST_SECRET;
  process.env.BETTER_AUTH_URL = "http://localhost:3000";
  delete process.env.ENABLE_GOOGLE_OAUTH;
  delete process.env.DATABASE_AUTH_TOKEN;

  /* The email module is fully mocked above: no SMTP credentials are needed
   * and no real message can ever leave this process. Captured mails keep
   * the template-rendered content for the link assertions below. */
  sendEmailMock.mockImplementation(
    async (input: { subject: string; html: string; text: string }) => {
      capturedEmails.push({ subject: input.subject, html: input.html, text: input.text });
      return { ok: true, messageId: "captured" };
    },
  );

  ({ getAuth } = await import("@/lib/auth"));
  auth = getAuth();
});

const errorDetails = (error: unknown): Record<string, unknown> => {
  const anyError = error as { body?: { details?: unknown }; details?: unknown };
  return ((anyError?.body?.details ?? anyError?.details) as Record<string, unknown>) ?? {};
};

const errorCode = (error: unknown): string | undefined => {
  const anyError = error as { body?: { code?: string }; code?: string; details?: { code?: string } };
  return anyError?.body?.code ?? anyError?.details?.code ?? anyError?.code;
};

const errorMessage = (error: unknown): string | undefined => {
  const anyError = error as { body?: { message?: string }; message?: string };
  return anyError?.body?.message ?? anyError?.message;
};

async function userRows(email: string): Promise<Array<Record<string, unknown>>> {
  const result = await scratch.execute({
    sql: "SELECT id, email, phone, role, email_verified, banned, password_hash FROM users WHERE email = ?",
    args: [email],
  });
  return result.rows as unknown as Array<Record<string, unknown>>;
}

async function countRows(table: string, where = "1=1", args: unknown[] = []): Promise<number> {
  const result = await scratch.execute({
    sql: `SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`,
    args: args as never[],
  });
  return Number((result.rows[0] as unknown as { n: unknown }).n);
}

const verifyEmailCount = () =>
  capturedEmails.filter((mail) => mail.subject.includes("Verify")).length;


/** Typed escape hatch: the server hook validates extra registration fields. */
const signUp = (body: Record<string, unknown>) => auth.api.signUpEmail({ body: body as never });

describe("M1 authentication foundation — integration", () => {
  it("T01: registration creates a customer with normalized phone", async () => {
    const response = await signUp({
      name: "Alice Rahman",
      email: "alice@example.com",
      phone: " 01712-345678 ",
      password: "passw0rd1",
      confirmPassword: "passw0rd1",
    });

    expect(response).toBeDefined();
    /* requireEmailVerification: no session token is issued at sign-up. */
    expect((response as { token: string | null }).token).toBeNull();

    const rows = await userRows("alice@example.com");
    expect(rows).toHaveLength(1);
    expect(rows[0].role).toBe("customer");
    expect(Number(rows[0].email_verified)).toBe(0);
    expect(rows[0].phone).toBe("+8801712345678");
    expect(rows[0].password_hash).toBeNull(); /* D6: reserved column untouched */
    expect(await countRows("accounts", "provider_id = ?", ["credential"])).toBe(1);
    expect(await countRows("sessions")).toBe(0);

    /* A verification email was dispatched (D4) carrying a 6-digit code. */
    expect(verifyEmailCount()).toBeGreaterThan(0);
  });

  it("T02: duplicate email registration returns the uniform response and creates nothing", async () => {
    const before = await countRows("users");
    const emailsBefore = verifyEmailCount();
    const response = await signUp({
      name: "Alice Duplicate",
      email: "ALICE@example.com",
      phone: "+8801911111111",
      password: "passw0rd1",
      confirmPassword: "passw0rd1",
    });

    expect((response as { token: string | null }).token).toBeNull();
    expect(await countRows("users")).toBe(before); /* no second row */
    expect(await countRows("accounts", "user_id = (SELECT id FROM users WHERE email = 'alice@example.com')")).toBe(1);
    /* The uniform (fake-success) response dispatches no verification email —
     * identical shape for existing and new addresses. */
    expect(verifyEmailCount()).toBe(emailsBefore);
  });

  it("T13: a client-supplied owner role is rejected outright and cannot escalate", async () => {
    const before = await countRows("users");
    await expect(
      signUp({
        name: "Escalator",
        email: "escalator@example.com",
        phone: "+8801912222222",
        password: "passw0rd9",
        confirmPassword: "passw0rd9",
        role: "owner",
      }),
    ).rejects.toSatisfy((error: unknown): boolean => {
      const code = errorCode(error);
      return (
        code === "FIELD_NOT_ALLOWED" ||
        code === "role_not_allowed" ||
        Boolean(errorMessage(error)?.toLowerCase().includes("role"))
      );
    });
    /* Nothing was created; no owner row exists anywhere. */
    expect(await countRows("users")).toBe(before);
    expect(await countRows("users", "role = ?", ["owner"])).toBe(0);
  });

  it("duplicate phone returns the generic registration failure (no existence hint)", async () => {
    const before = await countRows("users");
    await expect(
      signUp({
        name: "Bob Clone",
        email: "bob@example.com",
        phone: "01712345678", /* same normalized phone as alice */
        password: "passw0rd2",
        confirmPassword: "passw0rd2",
      }),
    ).rejects.toSatisfy((error: unknown): boolean => {
      const code = errorCode(error);
      const message = errorMessage(error);
      return (
        code === "registration_failed" ||
        code === "UNPROCESSABLE_ENTITY" ||
        message === "registration_failed"
      );
    });
    expect(await countRows("users")).toBe(before);
    expect(await userRows("bob@example.com")).toHaveLength(0);
  });

  it("missing required fields are rejected server-side with field details", async () => {
    await expect(
      signUp({ name: "No Phone", email: "nophone@example.com", password: "passw0rd1", confirmPassword: "passw0rd1" }),
    ).rejects.toSatisfy((error: unknown): boolean => {
      const details = errorDetails(error);
      return details.phone === "phone_required" || errorMessage(error) === "validation_failed";
    });
    await expect(
      signUp({ email: "noname@example.com", phone: "+8801912345678", password: "passw0rd1", confirmPassword: "passw0rd1" }),
    ).rejects.toSatisfy((error: unknown): boolean => {
      const details = errorDetails(error);
      return details.name === "name_required" || errorMessage(error) === "validation_failed";
    });
  });

  it("invalid email format is rejected server-side", async () => {
    await expect(
      signUp({ name: "Bad Email", email: "not-an-email", phone: "+8801912345679", password: "passw0rd1", confirmPassword: "passw0rd1" }),
    ).rejects.toSatisfy((error: unknown): boolean => {
      const details = errorDetails(error);
      return (
        details.email === "email_invalid" ||
        errorMessage(error) === "validation_failed" ||
        errorCode(error) === "INVALID_EMAIL"
      );
    });
  });

  it("password mismatch and weak passwords are rejected server-side", async () => {
    await expect(
      signUp({ name: "Mismatch", email: "mismatch@example.com", phone: "+8801912345677", password: "passw0rd1", confirmPassword: "different1" }),
    ).rejects.toSatisfy((error: unknown): boolean => {
      const details = errorDetails(error);
      return (
        details.confirmPassword === "password_mismatch" ||
        errorMessage(error) === "validation_failed"
      );
    });
    await expect(
      signUp({ name: "Weak", email: "weak@example.com", phone: "+8801912345676", password: "abcdefgh", confirmPassword: "abcdefgh" }),
    ).rejects.toSatisfy((error: unknown): boolean => {
      const details = errorDetails(error);
      return details.password === "password_weak" || errorMessage(error) === "validation_failed";
    });
  });

  it("email verification with the emailed 6-digit code verifies the account and sends a welcome email", async () => {
    const verificationEmail = capturedEmails.find((mail) => mail.subject.includes("Verify"));
    expect(verificationEmail).toBeDefined();
    /* OTP-only: the email contains no verification link at all. */
    expect(verificationEmail?.html).not.toContain("token=");
    const code = extractCode(verificationEmail?.html ?? "");
    expect(code).toMatch(/^\d{6}$/);

    const response = await auth.api.verifyEmailOTP({ body: { email: "alice@example.com", otp: code } });

    expect((response as { status?: boolean }).status).toBe(true);
    const rows = await userRows("alice@example.com");
    expect(Number(rows[0].email_verified)).toBe(1);
    expect(capturedEmails.some((mail) => mail.subject.includes("Welcome"))).toBe(true);
  });

  it("a replayed verification code is rejected (idempotent, grants nothing new)", async () => {
    const verificationEmail = capturedEmails.find((mail) => mail.subject.includes("Verify"));
    const code = extractCode(verificationEmail?.html ?? "");
    const sessionsBefore = await countRows("sessions", "user_id = (SELECT id FROM users WHERE email = 'alice@example.com')");

    await expect(
      auth.api.verifyEmailOTP({ body: { email: "alice@example.com", otp: code } }),
    ).rejects.toSatisfy((error: unknown): boolean => {
      const errCode = errorCode(error);
      const errMessage = errorMessage(error) ?? "";
      return errCode === "INVALID_OTP" || errMessage.includes("Invalid OTP");
    });

    /* The account stays verified and no additional session is created —
     * the replayed code cannot mint a new login. */
    const sessionsAfter = await countRows("sessions", "user_id = (SELECT id FROM users WHERE email = 'alice@example.com')");
    expect(sessionsAfter).toBe(sessionsBefore);
    expect(Number((await userRows("alice@example.com"))[0].email_verified)).toBe(1);
  });

  it("expired or forged verification LINK tokens are rejected (link path disabled, endpoint stays defensive)", async () => {
    /* Carol registers but never verifies. */
    await signUp({ name: "Carol Late", email: "carol@example.com", phone: "+8801912345670", password: "passw0rd3", confirmPassword: "passw0rd3" });
    const carolRow = (
      await scratch.execute({
        sql: "SELECT id FROM users WHERE email = 'carol@example.com'",
      })
    ).rows[0] as unknown as { id: string };
    const expiredToken = expiredVerificationJwt("carol@example.com", carolRow.id);

    await expect(auth.api.verifyEmail({ query: { token: expiredToken } })).rejects.toSatisfy(
      (error: unknown): boolean => {
        const code = errorCode(error);
        return (
          code === "TOKEN_EXPIRED" ||
          code === "INVALID_TOKEN" ||
          Boolean(errorMessage(error)?.toLowerCase().includes("token"))
        );
      },
    );
    const rows = await userRows("carol@example.com");
    expect(Number(rows[0].email_verified)).toBe(0);
  });

  it("T04: unverified customers cannot log in — the attempt delivers a fresh OTP and creates no session", async () => {
    const emailsBefore = verifyEmailCount();
    await expect(
      auth.api.signInEmail({ body: { email: "carol@example.com", password: "passw0rd3" } }),
    ).rejects.toSatisfy((error: unknown): boolean => {
      const code = errorCode(error);
      return (
        code === "EMAIL_NOT_VERIFIED" ||
        code === "email_not_verified" ||
        Boolean(errorMessage(error)?.toLowerCase().includes("verif"))
      );
    });
    /* sendOnSignIn: the blocked attempt triggered a fresh 6-digit code —
     * and no session row exists for carol. */
    expect(verifyEmailCount()).toBe(emailsBefore + 1);
    expect(
      await countRows("sessions", "user_id = (SELECT id FROM users WHERE email = 'carol@example.com')"),
    ).toBe(0);
  });

  it("T04: wrong password returns the generic invalid-credentials error", async () => {
    await expect(
      auth.api.signInEmail({ body: { email: "alice@example.com", password: "wrongpass9" } }),
    ).rejects.toSatisfy((error: unknown): boolean => {
      const code = errorCode(error);
      return (
        code === "INVALID_EMAIL_OR_PASSWORD" ||
        code === "invalid_email_or_password" ||
        Boolean(errorMessage(error)?.toLowerCase().includes("invalid"))
      );
    });
  });

  /**
   * Real HTTP sign-in through auth.handler — captures the actual Set-Cookie
   * header so cookie-dependent flows (logout, expiry, invalidation) run
   * against the genuine signed cookie.
   */
  async function handlerSignIn(email: string, password: string): Promise<string> {
    /* Each sign-in gets a fresh rate-limit bucket: the limiter keys on client
     * IP, and the test runtime has none (shared bucket), so tests would
     * otherwise throttle each other. This itself proves the limiter is
     * database-backed (T15 clears its own bucket in the throttling test). */
    await scratch.execute("DELETE FROM rate_limits");
    const response = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      }),
    );
    if (response.status !== 200) {
      throw new Error(`handler sign-in failed with status ${response.status}`);
    }
    const setCookie = response.headers.get("set-cookie");
    if (!setCookie) throw new Error("sign-in did not set a cookie");
    return setCookie.split(",").filter((part: string) => part.includes("session_token=")).join(",");
  }

  const sessionCookieValue = (setCookie: string): string => {
    const pair = setCookie
      .split(/[;,]/)
      .map((part) => part.trim())
      .find((part) => part.startsWith("kaqj-robo.session_token="));
    if (!pair) throw new Error("session cookie missing from Set-Cookie");
    return pair;
  };

  it("T03: verified customers can log in; HttpOnly cookie + seven-day session (D8)", async () => {
    const setCookie = await handlerSignIn("alice@example.com", "passw0rd1");

    /* Cookie hardening: HttpOnly, SameSite Lax; Secure appears only when the
     * base URL is HTTPS (test base is http). */
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie.toLowerCase()).toContain("samesite=lax");
    expect(setCookie).toMatch(/^__Secure-kaqj-robo\.session_token=|kaqj-robo\.session_token=/);

    const result = await scratch.execute({
      sql: "SELECT expires_at, created_at FROM sessions ORDER BY created_at DESC LIMIT 1",
    });
    const expiresAt = Number(result.rows[0].expires_at);
    const createdAt = Number(result.rows[0].created_at);
    const lifetime = expiresAt - createdAt;
    expect(Math.abs(lifetime - 7 * 24 * 3600)).toBeLessThanOrEqual(5);
  });

  it("T07: expired sessions fail resolution", async () => {
    const setCookie = await handlerSignIn("alice@example.com", "passw0rd1");
    const cookie = sessionCookieValue(setCookie);

    const token = decodeURIComponent(cookie.split("=")[1] ?? "");
    await scratch.execute({
      sql: "UPDATE sessions SET expires_at = unixepoch() - 60 WHERE token = ?",
      args: [token.split(".")[0]],
    });

    const resolved = await auth.api.getSession({
      headers: new Headers({ cookie: cookie }),
    });
    expect(resolved).toBeNull();
  });

  it("T06: logout deletes the server-side session row", async () => {
    const setCookie = await handlerSignIn("alice@example.com", "passw0rd1");
    const cookie = sessionCookieValue(setCookie);
    const token = decodeURIComponent(cookie.split("=")[1] ?? "").split(".")[0];

    expect(await countRows("sessions", "token = ?", [token])).toBe(1);

    const response = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-out", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
      }),
    );
    expect(response.status).toBe(200);

    expect(await countRows("sessions", "token = ?", [token])).toBe(0);
    const resolved = await auth.api.getSession({
      headers: new Headers({ cookie }),
    });
    expect(resolved).toBeNull();
  });

  it("T08: password reset is single-use, expiring and revokes existing sessions", async () => {
    const setCookie = await handlerSignIn("alice@example.com", "passw0rd1");
    const cookie = sessionCookieValue(setCookie);
    const oldToken = decodeURIComponent(cookie.split("=")[1] ?? "").split(".")[0];
    expect(await countRows("sessions", "token = ?", [oldToken])).toBe(1);

    const resetsBefore = capturedEmails.filter((mail) => /reset/i.test(mail.subject)).length;
    await auth.api.requestPasswordReset({
      body: { email: "alice@example.com", redirectTo: "http://localhost:3000/en/reset-password" },
    });
    const resetEmails = capturedEmails.filter((mail) => /reset/i.test(mail.subject));
    expect(resetEmails.length).toBeGreaterThan(resetsBefore);
    const resetTokens = extractTokens(resetEmails[resetEmails.length - 1].html);
    expect(resetTokens.length).toBeGreaterThan(0);

    /* The reset token is stored server-side with an expiry. */
    expect(
      await countRows("verifications", "identifier LIKE ?", [`reset-password:${resetTokens[0]}%`]),
    ).toBe(1);

    await auth.api.resetPassword({
      body: { newPassword: "freshPassword1", token: resetTokens[0] },
    });

    /* Every existing session was revoked immediately. */
    expect(await countRows("sessions", "token = ?", [oldToken])).toBe(0);
    const resolved = await auth.api.getSession({ headers: new Headers({ cookie }) });
    expect(resolved).toBeNull();
    /* The credential account password was replaced (accounts table, not users.password_hash). */
    expect(
      await countRows(
        "accounts",
        "provider_id = ? AND password IS NOT NULL AND user_id = (SELECT id FROM users WHERE email = 'alice@example.com')",
        ["credential"],
      ),
    ).toBe(1);
    const aliceRows = await userRows("alice@example.com");
    expect(aliceRows[0].password_hash).toBeNull();

    /* Login with the new password works. */
    const reLogin = await auth.api.signInEmail({
      body: { email: "alice@example.com", password: "freshPassword1" },
    });
    expect((reLogin as { token?: string }).token).toBeTruthy();

    /* The reset token is single-use. */
    await expect(
      auth.api.resetPassword({ body: { newPassword: "anotherPass1", token: resetTokens[0] } }),
    ).rejects.toSatisfy((error: unknown): boolean => {
      const code = errorCode(error);
      return (
        code === "INVALID_TOKEN" ||
        Boolean(errorMessage(error)?.toLowerCase().includes("token")) ||
        Boolean(errorMessage(error)?.toLowerCase().includes("invalid"))
      );
    });
  });

  it("T15: repeated credential attempts are throttled with HTTP 429", async () => {
    await scratch.execute("DELETE FROM rate_limits");
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const response = await auth.handler(
        new Request("http://localhost:3000/api/auth/sign-in/email", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: "alice@example.com", password: "wrongpass0" }),
        }),
      );
      statuses.push(response.status);
    }
    /* Three failures pass through with the generic error; the fourth is
     * throttled by the built-in 3-per-10-second credential rule. */
    expect(statuses).toEqual([401, 401, 401, 429]);
    /* The limiter state really lives in the database table. */
    expect(await countRows("rate_limits")).toBeGreaterThan(0);
  });

  it("D7: Google OAuth is disabled when the environment does not opt in", () => {
    const options = (auth as unknown as { options?: { socialProviders?: Record<string, unknown> } }).options;
    expect(options).toBeDefined();
    expect(Object.keys(options?.socialProviders ?? {})).toHaveLength(0);
  });

  it("T15: rate limiting is enabled with database storage", () => {
    const options = (auth as unknown as {
      options?: { rateLimit?: { enabled?: boolean; storage?: string } };
    }).options;
    expect(options?.rateLimit?.enabled).toBe(true);
    expect(options?.rateLimit?.storage).toBe("database");
  });
});
