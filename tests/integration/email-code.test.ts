import { createHmac } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Email verification code suite — runs the real Better Auth server API
 * (email-otp plugin + core verification endpoints) against a scratch file
 * database built from the committed migrations. The transactional email
 * module (`@/lib/email/brevo`) is mocked in-process: codes are read from the
 * captured emails, never from the database plaintext, and no SMTP relay,
 * credentials or network are involved.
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

/* The verification email renders the code inside a stable data attribute. */
function extractCode(html: string): string {
  const match = html.match(/data-verification-code="(\d{6})"/);
  return match?.[1] ?? "";
}

function latestVerificationEmail(): CapturedEmail | undefined {
  const mails = capturedEmails.filter((mail) => mail.subject.includes("Verify your email"));
  return mails[mails.length - 1];
}

const verifyEmailCount = () =>
  capturedEmails.filter((mail) => mail.subject.includes("Verify")).length;

const welcomeCount = () =>
  capturedEmails.filter((mail) => mail.subject.includes("Welcome")).length;

/* Crafts the same HMAC the server uses to store codes (peppered hash). */
function expectedStoredHash(code: string): string {
  return createHmac("sha256", testSecret)
    .update(`kaqj-robo:email-verification-otp:${code}`)
    .digest("base64url");
}

/** Endpoint rate limits are 3/60s per path — tests reset the shared buckets. */
async function clearRateLimits(): Promise<void> {
  await scratch.execute("DELETE FROM rate_limits");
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

  sendEmailMock.mockImplementation(
    async (input: { subject: string; html: string; text: string }) => {
      capturedEmails.push({ subject: input.subject, html: input.html, text: input.text });
      return { ok: true, messageId: "captured" };
    },
  );

  ({ getAuth } = await import("@/lib/auth"));
  auth = getAuth();
});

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
    sql: "SELECT id, email, email_verified, role FROM users WHERE email = ?",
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

const otpIdentifier = (email: string) => `email-verification-otp-${email}`;

/** Registers a fresh customer through the real server API. */
async function register(email: string, phone: string): Promise<void> {
  await auth.api.signUpEmail({
    body: {
      name: "Test User",
      email,
      phone,
      password: "passw0rd1",
      confirmPassword: "passw0rd1",
    } as never,
  });
}

/** Real HTTP sign-in through auth.handler — exposes status + Set-Cookie. */
async function handlerSignIn(email: string, password: string): Promise<Response> {
  await clearRateLimits();
  return auth.handler(
    new Request("http://localhost:3000/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    }),
  );
}

/** The code row must exist, hold only the peppered hash and not be expired. */
async function expectCodeRow(email: string, code: string): Promise<void> {
  const result = await scratch.execute({
    sql: "SELECT identifier, value, expires_at FROM verifications WHERE identifier = ?",
    args: [otpIdentifier(email)],
  });
  const rows = result.rows as unknown as Array<{ identifier: string; value: string; expires_at: number }>;
  expect(rows).toHaveLength(1);
  expect(rows[0].identifier).toBe(otpIdentifier(email));
  /* Hash format `hmac:attempts` — the plaintext code never reaches storage. */
  const [storedHash, attempts] = rows[0].value.split(":");
  expect(storedHash).toBe(expectedStoredHash(code));
  expect(rows[0].value).not.toContain(code);
  expect(Number(attempts)).toBe(0);
  expect(Number(rows[0].expires_at)).toBeGreaterThan(Math.floor(Date.now() / 1000));
}

describe("email verification code — integration", () => {
  it("registration email carries ONLY the 6-digit code — no link, no button — stored as a peppered hash", async () => {
    await register("coded@example.com", "+8801710000001");
    const mail = latestVerificationEmail();
    expect(mail).toBeDefined();

    const code = extractCode(mail?.html ?? "");
    expect(code).toMatch(/^\d{6}$/);
    /* OTP-only policy: the single verification path is the code. The email
     * must NOT contain any verification URL, button or token. */
    expect(mail?.html).not.toContain("/api/auth/verify-email");
    expect(mail?.html).not.toContain("token=");
    expect(mail?.html).not.toContain("href=");
    expect(mail?.text).not.toContain("Link:");
    expect(mail?.text).toContain(`যাচাই কোড: ${code}`);
    expect(mail?.html).toContain("প্রিয় Test User,");
    expect(mail?.html).toContain("Hello Test User,");
    expect(mail?.html).not.toContain("নমস্কার");

    await expectCodeRow("coded@example.com", code);
    /* No link token identifier was persisted for the registration flow. */
    expect(
      await countRows("verifications", "identifier = ?", ["coded@example.com"]),
    ).toBe(0);
  });

  it("correct code verifies the email, activates the account, signs in and sends one welcome", async () => {
    await register("activate@example.com", "+8801710000002");
    const code = extractCode(latestVerificationEmail()?.html ?? "");
    const welcomeBefore = welcomeCount();
    await clearRateLimits();

    const response = await auth.api.verifyEmailOTP({ body: { email: "activate@example.com", otp: code } });

    expect((response as { status?: boolean }).status).toBe(true);
    /* autoSignInAfterVerification: the code path mints the same session as the link. */
    expect((response as { token?: string | null }).token).toBeTruthy();
    expect(await countRows("sessions", "user_id = (SELECT id FROM users WHERE email = 'activate@example.com')")).toBe(1);
    expect(Number((await userRows("activate@example.com"))[0].email_verified)).toBe(1);
    expect(welcomeCount()).toBe(welcomeBefore + 1);

    /* Activation complete: sign-in with the password now succeeds. */
    await clearRateLimits();
    const signIn = await auth.api.signInEmail({ body: { email: "activate@example.com", password: "passw0rd1" } });
    expect(signIn).toBeDefined();
  });

  it("wrong codes count attempts; after three failures even the correct code is locked", async () => {
    await register("attempts@example.com", "+8801710000003");
    const code = extractCode(latestVerificationEmail()?.html ?? "");
    /* Wrong guesses that are guaranteed to differ from the real code. */
    const wrongA = code === "000000" ? "111111" : "000000";
    const wrongB = code === "999999" ? "888888" : "999999";

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await clearRateLimits();
      await expect(
        auth.api.verifyEmailOTP({ body: { email: "attempts@example.com", otp: attempt % 2 === 0 ? wrongA : wrongB } }),
      ).rejects.toSatisfy((error: unknown): boolean => {
        const errCode = errorCode(error);
        const errMessage = errorMessage(error) ?? "";
        /* Error surfaces as INVALID_OTP code or its message — never which digits were right. */
        return errCode === "INVALID_OTP" || errMessage.includes("Invalid OTP") || errMessage.includes("INVALID_OTP");
      });
    }

    await clearRateLimits();
    await expect(
      auth.api.verifyEmailOTP({ body: { email: "attempts@example.com", otp: code } }),
    ).rejects.toSatisfy((error: unknown): boolean => {
      const errCode = errorCode(error);
      const errMessage = errorMessage(error) ?? "";
      return errCode === "TOO_MANY_ATTEMPTS" || errMessage.includes("Too many attempts");
    });
    /* Brute-force gate held: the account stays unverified. */
    expect(Number((await userRows("attempts@example.com"))[0].email_verified)).toBe(0);
  });

  it("an expired code is rejected with OTP_EXPIRED and leaves the account unverified", async () => {
    await register("expired@example.com", "+8801710000004");
    const code = extractCode(latestVerificationEmail()?.html ?? "");
    await scratch.execute({
      sql: "UPDATE verifications SET expires_at = ? WHERE identifier = ?",
      args: [Math.floor(Date.now() / 1000) - 10, otpIdentifier("expired@example.com")],
    });
    await clearRateLimits();

    await expect(
      auth.api.verifyEmailOTP({ body: { email: "expired@example.com", otp: code } }),
    ).rejects.toSatisfy((error: unknown): boolean => {
      const errCode = errorCode(error);
      const errMessage = errorMessage(error) ?? "";
      return errCode === "OTP_EXPIRED" || errMessage.includes("OTP expired");
    });
    expect(Number((await userRows("expired@example.com"))[0].email_verified)).toBe(0);
  });

  it("a verified code is single-use — reuse is rejected", async () => {
    await register("reuse@example.com", "+8801710000005");
    const code = extractCode(latestVerificationEmail()?.html ?? "");
    await clearRateLimits();
    const first = await auth.api.verifyEmailOTP({ body: { email: "reuse@example.com", otp: code } });
    expect((first as { status?: boolean }).status).toBe(true);
    expect(Number((await userRows("reuse@example.com"))[0].email_verified)).toBe(1);

    await clearRateLimits();
    await expect(
      auth.api.verifyEmailOTP({ body: { email: "reuse@example.com", otp: code } }),
    ).rejects.toSatisfy((error: unknown): boolean => {
      const errCode = errorCode(error);
      const errMessage = errorMessage(error) ?? "";
      return errCode === "INVALID_OTP" || errMessage.includes("Invalid OTP");
    });
  });

  it("resending through the plugin endpoint invalidates the previous code; the new code verifies", async () => {
    await register("resend@example.com", "+8801710000006");
    const oldCode = extractCode(latestVerificationEmail()?.html ?? "");

    /* The verification page's resend calls the email-otp plugin's own
     * endpoint: a fresh code is issued (previous row deleted) and the
     * code-only email carries the resolved personal greeting. */
    const emailsBefore = capturedEmails.length;
    await auth.api.sendVerificationOTP({
      body: { email: "resend@example.com", type: "email-verification" },
    });
    expect(capturedEmails.length).toBe(emailsBefore + 1);
    const resendMail = capturedEmails[capturedEmails.length - 1];
    expect(resendMail.subject).toContain("verification code");
    expect(resendMail.html).toContain("প্রিয় Test User,");
    expect(resendMail.html).not.toContain("href=");

    const newCode = extractCode(resendMail.html);
    expect(newCode).toMatch(/^\d{6}$/);
    expect(newCode).not.toBe(oldCode);
    /* Old code is dead immediately after resend. */
    await clearRateLimits();
    await expect(
      auth.api.verifyEmailOTP({ body: { email: "resend@example.com", otp: oldCode } }),
    ).rejects.toSatisfy((error: unknown): boolean => {
      const errCode = errorCode(error);
      const errMessage = errorMessage(error) ?? "";
      return errCode === "INVALID_OTP" || errMessage.includes("Invalid OTP");
    });

    await clearRateLimits();
    const response = await auth.api.verifyEmailOTP({ body: { email: "resend@example.com", otp: newCode } });
    expect((response as { status?: boolean }).status).toBe(true);
    expect(Number((await userRows("resend@example.com"))[0].email_verified)).toBe(1);
  });

  it("plugin resend requests are rate limited (HTTP 429 after the third within the window)", async () => {
    await register("resendlimit@example.com", "+8801710000007");

    /* IP-based rate limits run on real HTTP requests, so this drives the
     * actual /api/auth/email-otp/send-verification-otp endpoint like the UI
     * resend button does. */
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const response = await auth.handler(
        new Request("http://localhost:3000/api/auth/email-otp/send-verification-otp", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: "resendlimit@example.com", type: "email-verification" }),
        }),
      );
      statuses.push(response.status);
    }
    /* The plugin default for OTP sends: 3 per 60s. */
    expect(statuses).toEqual([200, 200, 200, 429]);
    expect(await countRows("rate_limits")).toBeGreaterThan(0);
  });

  it("a code cannot verify another user's email", async () => {
    /* Registration sends synchronously through the mocked transport, so the
     * code captured right after each signUp belongs to that user. */
    await register("owner-a@example.com", "+8801710000008");
    const codeA = extractCode(latestVerificationEmail()?.html ?? "");
    await register("owner-b@example.com", "+8801710000009");
    const codeB = extractCode(latestVerificationEmail()?.html ?? "");
    expect(codeA).toMatch(/^\d{6}$/);
    expect(codeB).toMatch(/^\d{6}$/);
    expect(codeB).not.toBe(codeA);

    await clearRateLimits();
    await expect(
      auth.api.verifyEmailOTP({ body: { email: "owner-b@example.com", otp: codeA } }),
    ).rejects.toSatisfy((error: unknown): boolean => {
      const errCode = errorCode(error);
      const errMessage = errorMessage(error) ?? "";
      return errCode === "INVALID_OTP" || errMessage.includes("Invalid OTP");
    });
    expect(Number((await userRows("owner-b@example.com"))[0].email_verified)).toBe(0);
    expect(Number((await userRows("owner-a@example.com"))[0].email_verified)).toBe(0);

    /* B's own code still works — the bound is per email, not global. */
    await clearRateLimits();
    const response = await auth.api.verifyEmailOTP({ body: { email: "owner-b@example.com", otp: codeB } });
    expect((response as { status?: boolean }).status).toBe(true);
  });

  it("the core send-verification-email endpoint is also OTP-only (no link on any verification path)", async () => {
    await register("corepath@example.com", "+8801710000011");

    const emailsBefore = capturedEmails.length;
    await auth.api.sendVerificationEmail({ body: { email: "corepath@example.com" } });
    expect(capturedEmails.length).toBe(emailsBefore + 1);
    const mail = capturedEmails[capturedEmails.length - 1];
    expect(mail.subject).toContain("Verify your email");
    expect(mail.html).toContain('data-verification-code="');
    expect(mail.html).not.toContain("token=");
    expect(mail.html).not.toContain("href=");
    /* The freshly issued code verifies. */
    const code = extractCode(mail.html);
    await clearRateLimits();
    const response = await auth.api.verifyEmailOTP({ body: { email: "corepath@example.com", otp: code } });
    expect((response as { status?: boolean }).status).toBe(true);
  });

  it("an unverified login attempt with the correct password sends a fresh code, creates no session and redirects through the OTP page", async () => {
    /* The customer registered but closed the browser before verifying. */
    await register("returned@example.com", "+8801710000012");
    const oldCode = extractCode(latestVerificationEmail()?.html ?? "");
    const emailsBefore = verifyEmailCount();

    const response = await handlerSignIn("returned@example.com", "passw0rd1");

    /* The sign-in is rejected with FORBIDDEN EMAIL_NOT_VERIFIED... */
    expect(response.status).toBe(403);
    const body = (await response.json()) as { code?: string; message?: string };
    expect(body.code ?? "").toBe("EMAIL_NOT_VERIFIED");
    /* ...no session cookie and no session row — dashboard access is
     * impossible server-side, not just client-side. */
    expect(response.headers.get("set-cookie") ?? "").not.toContain("session_token=");
    expect(
      await countRows("sessions", "user_id = (SELECT id FROM users WHERE email = 'returned@example.com')"),
    ).toBe(0);

    /* sendOnSignIn dispatched a FRESH code by email — still OTP-only. */
    expect(verifyEmailCount()).toBe(emailsBefore + 1);
    const freshMail = latestVerificationEmail();
    const newCode = extractCode(freshMail?.html ?? "");
    expect(newCode).toMatch(/^\d{6}$/);
    expect(newCode).not.toBe(oldCode);
    expect(freshMail?.html).not.toContain("href=");

    /* The old code was invalidated by the fresh issue; the new one verifies. */
    await clearRateLimits();
    await expect(
      auth.api.verifyEmailOTP({ body: { email: "returned@example.com", otp: oldCode } }),
    ).rejects.toSatisfy((error: unknown): boolean => {
      const errCode = errorCode(error);
      const errMessage = errorMessage(error) ?? "";
      return errCode === "INVALID_OTP" || errMessage.includes("Invalid OTP");
    });
    await clearRateLimits();
    const verified = await auth.api.verifyEmailOTP({ body: { email: "returned@example.com", otp: newCode } });
    expect((verified as { status?: boolean }).status).toBe(true);
    expect(Number((await userRows("returned@example.com"))[0].email_verified)).toBe(1);

    /* The customer is never asked to register again: the same credentials
     * now log in normally. */
    const signIn = await auth.api.signInEmail({ body: { email: "returned@example.com", password: "passw0rd1" } });
    expect((signIn as { token?: string }).token).toBeTruthy();
  });

  it("repeated unverified login attempts are rate limited and cannot spam unlimited email sends", async () => {
    await register("hammer@example.com", "+8801710000013");
    const emailsBefore = verifyEmailCount();

    const statuses: number[] = [];
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const response = await auth.handler(
        new Request("http://localhost:3000/api/auth/sign-in/email", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: "hammer@example.com", password: "passw0rd1" }),
        }),
      );
      statuses.push(response.status);
    }
    /* Three unverified sign-ins pass the password check (403 each, each
     * with one fresh code); the fourth is throttled by the built-in
     * 3-per-10s credential rule — no fourth email. */
    expect(statuses).toEqual([403, 403, 403, 429]);
    expect(verifyEmailCount() - emailsBefore).toBe(3);
    expect(await countRows("rate_limits")).toBeGreaterThan(0);
  });
});
