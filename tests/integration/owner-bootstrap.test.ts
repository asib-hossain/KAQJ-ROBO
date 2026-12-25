import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Auth } from "@/lib/auth";
import * as bootstrapRoute from "@/app/api/owner-bootstrap/route";

/**
 * ENV-based Owner Bootstrap integration suite — drives the REAL route
 * handler (app/api/owner-bootstrap) against a scratch file database built
 * from the committed migrations, exactly like the existing suites. Never
 * touches production.
 *
 * Real layers under test: config gate (fail-closed 404) → DB-backed rate
 * limiter (rate_limits table) → constant-time secret check → precondition
 * battery + transactional promotion + immutable audit rows + disable flag.
 *
 * Accounts are registered and verified through the REAL Better Auth API
 * (real sign-up + real OTP verification — verification is never bypassed
 * even in tests); the email boundary is mocked in-process like every M1
 * suite. Identity fields sent in a request body are proven to be ignored.
 *
 * The scratch DB accumulates state like a real deployment; the write-once
 * disable flag is reset explicitly between phases that need a pristine
 * bootstrap state (mirrors an operator deleting the flag row).
 */

const { sendEmailMock } = vi.hoisted(() => ({ sendEmailMock: vi.fn() }));

vi.mock("@/lib/email/brevo", () => ({ sendEmail: sendEmailMock }));

let auth: Auth = null as unknown as Auth;
let getAuth: (typeof import("@/lib/auth"))["getAuth"];
let scratch: import("@libsql/client").Client;

const BASE = "http://localhost:3000";
const STRONG_SECRET = "otb_live_4f9c1c77e2b64d0da1c3e5f7a8b9c0d2";
const TARGET_EMAIL = "owner@bootstrap.test";
const TARGET_PHONE = "01712345678"; // stored canonically as +8801712345678

interface CapturedEmail {
  subject: string;
  html: string;
}

const capturedEmails: CapturedEmail[] = [];

/* ------------------------------------------------------------------ */
/* Environment helpers                                                 */
/* ------------------------------------------------------------------ */

function arm(input?: { email?: string; phone?: string; secret?: string }): void {
  process.env.OWNER_EMAIL = input?.email ?? TARGET_EMAIL;
  process.env.OWNER_PHONE = input?.phone ?? TARGET_PHONE;
  process.env.OWNER_BOOTSTRAP_SECRET = input?.secret ?? STRONG_SECRET;
}

function disarm(): void {
  delete process.env.OWNER_EMAIL;
  delete process.env.OWNER_PHONE;
  delete process.env.OWNER_BOOTSTRAP_SECRET;
}

/* ------------------------------------------------------------------ */
/* Request helpers                                                     */
/* ------------------------------------------------------------------ */

let requestCounter = 0;

function bootstrapRequest(input?: {
  secret?: string | null;
  ip?: string;
  body?: unknown;
}): Request {
  requestCounter += 1;
  const headers: Record<string, string> = {
    "x-forwarded-for": input?.ip ?? `10.7.0.${requestCounter}`,
    "content-type": "application/json",
  };
  if (input?.secret !== null) {
    headers["x-owner-bootstrap-secret"] = input?.secret ?? STRONG_SECRET;
  }
  return new Request(`${BASE}/api/owner-bootstrap`, {
    method: "POST",
    headers,
    body: input?.body === undefined ? undefined : JSON.stringify(input.body),
  });
}

const post = (input?: Parameters<typeof bootstrapRequest>[0]) =>
  bootstrapRoute.POST(bootstrapRequest(input));

async function bodyOf(
  response: Response,
): Promise<Record<string, unknown>> {
  return (await response.json()) as Record<string, unknown>;
}

/* ------------------------------------------------------------------ */
/* Scratch DB helpers                                                  */
/* ------------------------------------------------------------------ */

async function clearRateLimits(): Promise<void> {
  await scratch.execute("DELETE FROM rate_limits");
}

async function clearBootstrapRateLimits(): Promise<void> {
  await scratch.execute("DELETE FROM rate_limits WHERE key LIKE '%|/api/owner-bootstrap'");
}

/** Resets the write-once disable flag + bootstrap audit rows (scratch only). */
async function resetBootstrapState(): Promise<void> {
  await scratch.execute(
    "DELETE FROM site_settings WHERE key = 'owner_bootstrap_completed_at'",
  );
  await scratch.execute(
    "DELETE FROM admin_audit_logs WHERE action LIKE 'owner_bootstrap%'",
  );
}

async function completedFlagValue(): Promise<string | null> {
  const row = await scratch.execute(
    "SELECT value FROM site_settings WHERE key = 'owner_bootstrap_completed_at'",
  );
  if (row.rows.length === 0) return null;
  return String((row.rows[0] as Record<string, unknown>).value);
}

async function auditRows(action: string): Promise<
  Array<{ id: unknown; target_user_id: unknown; details: string }>
> {
  const row = await scratch.execute({
    sql: "SELECT id, target_user_id, details FROM admin_audit_logs WHERE action = ? ORDER BY created_at",
    args: [action],
  });
  return row.rows as unknown as Array<{
    id: unknown;
    target_user_id: unknown;
    details: string;
  }>;
}

async function userIdFor(email: string): Promise<string> {
  const row = await scratch.execute({
    sql: "SELECT id FROM users WHERE email = ?",
    args: [email],
  });
  return String((row.rows[0] as Record<string, unknown>).id);
}

async function roleFor(email: string): Promise<string | undefined> {
  const row = await scratch.execute({
    sql: "SELECT role FROM users WHERE email = ?",
    args: [email],
  });
  if (row.rows.length === 0) return undefined;
  return String((row.rows[0] as Record<string, unknown>).role);
}

type UserRow = Record<string, unknown>;

async function userRow(email: string): Promise<UserRow> {
  const row = await scratch.execute({
    sql: "SELECT * FROM users WHERE email = ?",
    args: [email],
  });
  return row.rows[0] as unknown as UserRow;
}

async function accountRow(userId: string): Promise<UserRow | null> {
  const row = await scratch.execute({
    sql: "SELECT * FROM accounts WHERE user_id = ? AND provider_id = 'credential'",
    args: [userId],
  });
  return (row.rows[0] as unknown as UserRow) ?? null;
}

/* ------------------------------------------------------------------ */
/* Account provisioning (REAL sign-up + REAL OTP verification)         */
/* ------------------------------------------------------------------ */

function extractCode(html: string): string {
  return html.match(/data-verification-code="(\d{6})"/)?.[1] ?? "";
}

async function provisionVerifiedCustomer(
  email: string,
  phone: string,
): Promise<void> {
  await clearRateLimits();
  await auth.api.signUpEmail({
    body: {
      name: "Bootstrap Test",
      email,
      phone,
      password: "passw0rd1",
      confirmPassword: "passw0rd1",
    } as never,
  });
  const mails = capturedEmails.filter((mail) => mail.subject.includes("Verify"));
  const code = extractCode(mails[mails.length - 1]?.html ?? "");
  expect(code).toMatch(/^\d{6}$/);
  await clearRateLimits();
  const verified = await auth.api.verifyEmailOTP({ body: { email, otp: code } });
  expect((verified as { status?: boolean }).status).toBe(true);
}

async function provisionUnverifiedCustomer(
  email: string,
  phone: string,
): Promise<void> {
  await clearRateLimits();
  await auth.api.signUpEmail({
    body: {
      name: "Pending User",
      email,
      phone,
      password: "passw0rd1",
      confirmPassword: "passw0rd1",
    } as never,
  });
}

/* ------------------------------------------------------------------ */
/* Suite                                                               */
/* ------------------------------------------------------------------ */

describe("owner bootstrap — integration (env-based, one-time)", () => {
  beforeEach(async () => {
    if (auth) {
      disarm();
      return;
    }

    const { createScratchDatabase, TEST_SECRET } = await import(
      "@/tests/helpers/scratch-db"
    );
    const { dbPath, client } = await createScratchDatabase();
    scratch = client;

    process.env.DATABASE_URL = `file:${dbPath}`;
    process.env.BETTER_AUTH_SECRET = TEST_SECRET;
    process.env.BETTER_AUTH_URL = BASE;
    delete process.env.ENABLE_GOOGLE_OAUTH;
    delete process.env.DATABASE_AUTH_TOKEN;

    /* No SMTP relay, credentials or network can ever be reached. */
    sendEmailMock.mockImplementation(
      async (input: { subject: string; html: string }) => {
        capturedEmails.push({ subject: input.subject, html: input.html });
        return { ok: true, messageId: "captured" };
      },
    );

    ({ getAuth } = await import("@/lib/auth"));
    auth = getAuth();
  });

  it("B01: unconfigured bootstrap answers a uniform 404 and writes nothing", async () => {
    disarm();
    const response = await post();
    expect(response.status).toBe(404);
    expect(await bodyOf(response)).toEqual({ error: "not_found" });
    expect((await auditRows("owner_bootstrap_refused")).length).toBe(0);
    expect((await auditRows("owner_bootstrap_completed")).length).toBe(0);
  });

  it("B02: invalid configuration (bad phone) answers the same uniform 404", async () => {
    arm({ phone: "12345" });
    const response = await post();
    expect(response.status).toBe(404);
    expect(await bodyOf(response)).toEqual({ error: "not_found" });
  });

  it("B03: weak secret configuration answers the same uniform 404", async () => {
    arm({ secret: "a".repeat(40) });
    const response = await post();
    expect(response.status).toBe(404);
    expect(await bodyOf(response)).toEqual({ error: "not_found" });
  });

  it("B04: missing or wrong secret answers a uniform 401 without auditing", async () => {
    arm();
    const missing = await post({ secret: null });
    expect(missing.status).toBe(401);
    expect((await bodyOf(missing)).error).toBe("invalid_bootstrap_secret");

    const wrong = await post({ secret: "totally-not-the-secret" });
    expect(wrong.status).toBe(401);
    expect((await bodyOf(wrong)).error).toBe("invalid_bootstrap_secret");

    expect((await auditRows("owner_bootstrap_refused")).length).toBe(0);
  });

  it("B05: valid secret without a matching account refuses 404 and audits it", async () => {
    arm(); // TARGET_EMAIL has no account yet
    const before = (await auditRows("owner_bootstrap_refused")).length;
    const response = await post();
    expect(response.status).toBe(404);
    expect((await bodyOf(response)).error).toBe("account_not_found");
    const rows = await auditRows("owner_bootstrap_refused");
    expect(rows.length).toBe(before + 1);
    const details = JSON.parse(rows[rows.length - 1].details as string);
    expect(details.reason).toBe("account_not_found");
    expect(details.configuredEmail).toBe(TARGET_EMAIL);
    expect(details.mechanism).toBe("env-bootstrap");
  });

  it("B06: phone mismatch refuses with 409, keeps the role, audits it", async () => {
    await provisionVerifiedCustomer("mismatch@bootstrap.test", "01712345601");
    arm({ email: "mismatch@bootstrap.test", phone: "01799999999" });
    const before = (await auditRows("owner_bootstrap_refused")).length;
    const response = await post();
    expect(response.status).toBe(409);
    expect((await bodyOf(response)).error).toBe("phone_mismatch");
    expect(await roleFor("mismatch@bootstrap.test")).toBe("customer");
    const rows = await auditRows("owner_bootstrap_refused");
    expect(rows.length).toBe(before + 1);
    expect(JSON.parse(rows[rows.length - 1].details as string).reason).toBe(
      "phone_mismatch",
    );
  });

  it("B07: an unverified email refuses with 409 (OTP gate never bypassed)", async () => {
    await provisionUnverifiedCustomer("pending@bootstrap.test", "01712345602");
    arm({ email: "pending@bootstrap.test", phone: "01712345602" });
    const before = (await auditRows("owner_bootstrap_refused")).length;
    const response = await post();
    expect(response.status).toBe(409);
    expect((await bodyOf(response)).error).toBe("email_not_verified");
    expect(await roleFor("pending@bootstrap.test")).toBe("customer");
    const rows = await auditRows("owner_bootstrap_refused");
    expect(rows.length).toBe(before + 1);
    expect(JSON.parse(rows[rows.length - 1].details as string).reason).toBe(
      "email_not_verified",
    );
  });

  it("B08: a suspended account refuses with 409", async () => {
    await provisionVerifiedCustomer("banned@bootstrap.test", "01712345603");
    await scratch.execute({
      sql: "UPDATE users SET banned = 1 WHERE email = 'banned@bootstrap.test'",
    });
    arm({ email: "banned@bootstrap.test", phone: "01712345603" });
    const before = (await auditRows("owner_bootstrap_refused")).length;
    const response = await post();
    expect(response.status).toBe(409);
    expect((await bodyOf(response)).error).toBe("target_suspended");
    const rows = await auditRows("owner_bootstrap_refused");
    expect(rows.length).toBe(before + 1);
  });

  it("B09: a non-customer role refuses with 409", async () => {
    await provisionVerifiedCustomer("admined@bootstrap.test", "01712345604");
    await scratch.execute({
      sql: "UPDATE users SET role = 'admin' WHERE email = 'admined@bootstrap.test'",
    });
    arm({ email: "admined@bootstrap.test", phone: "01712345604" });
    const before = (await auditRows("owner_bootstrap_refused")).length;
    const response = await post();
    expect(response.status).toBe(409);
    expect((await bodyOf(response)).error).toBe("target_not_customer");
    expect(await roleFor("admined@bootstrap.test")).toBe("admin");
    const rows = await auditRows("owner_bootstrap_refused");
    expect(rows.length).toBe(before + 1);
  });

  it("B10: a different existing owner refuses with 409 owner_already_exists", async () => {
    await provisionVerifiedCustomer("secondowner@bootstrap.test", "01712345605");
    await provisionVerifiedCustomer("victim@bootstrap.test", "01712345606");
    await scratch.execute({
      sql: "UPDATE users SET role = 'owner' WHERE email = 'secondowner@bootstrap.test'",
    });
    arm({ email: "victim@bootstrap.test", phone: "01712345606" });
    const before = (await auditRows("owner_bootstrap_refused")).length;
    const response = await post();
    expect(response.status).toBe(409);
    expect((await bodyOf(response)).error).toBe("owner_already_exists");
    expect(await roleFor("victim@bootstrap.test")).toBe("customer");
    const rows = await auditRows("owner_bootstrap_refused");
    expect(rows.length).toBe(before + 1);
    expect(JSON.parse(rows[rows.length - 1].details as string).reason).toBe(
      "owner_already_exists",
    );
    /* Restore the no-owner invariant for the promotion phase below. */
    await scratch.execute({
      sql: "UPDATE users SET role = 'customer' WHERE email = 'secondowner@bootstrap.test'",
    });
  });

  it("B11: an already-owner target heals a missing flag and answers already_owner", async () => {
    await provisionVerifiedCustomer("already@bootstrap.test", "01712345607");
    await scratch.execute({
      sql: "UPDATE users SET role = 'owner' WHERE email = 'already@bootstrap.test'",
    });
    arm({ email: "already@bootstrap.test", phone: "01712345607" });
    const response = await post();
    expect(response.status).toBe(200);
    expect(await bodyOf(response)).toEqual({ status: "already_owner", disabled: true });
    expect(await completedFlagValue()).not.toBeNull();
    const rows = await auditRows("owner_bootstrap_completed");
    expect(rows.length).toBe(1);
    expect(JSON.parse(rows[0].details as string).status).toBe("already_owner");
    /* Restore the pristine state for the promotion phase below. */
    await resetBootstrapState();
    await scratch.execute({
      sql: "UPDATE users SET role = 'customer' WHERE email = 'already@bootstrap.test'",
    });
  });

  it("B12: the happy path promotes exactly the configured account, then disables itself", async () => {
    await provisionVerifiedCustomer("second@bootstrap.test", "01712345609");
    const otherBefore = await userRow("second@bootstrap.test");

    await provisionVerifiedCustomer(TARGET_EMAIL, TARGET_PHONE);
    arm();
    const targetBefore = await userRow(TARGET_EMAIL);
    const targetId = await userIdFor(TARGET_EMAIL);
    const accountBefore = await accountRow(targetId);

    /* Identity fields in the request body must be ignored — the ONLY
     * identity source is the server-side environment configuration. */
    const response = await post({
      body: { email: "attacker@evil.test", phone: "+8801700000000", role: "owner" },
    });
    expect(response.status).toBe(200);
    expect(await bodyOf(response)).toEqual({
      status: "promoted",
      role: "owner",
      email: "ow***@bootstrap.test",
    });

    expect(await roleFor(TARGET_EMAIL)).toBe("owner");
    expect(await roleFor("attacker@evil.test")).toBeUndefined();
    expect(await completedFlagValue()).not.toBeNull();

    /* Preserve-everything check: only `role` changed (and updated_at moved
     * forward). Email, phone, name, verification, ban state, timestamps. */
    const targetAfter = await userRow(TARGET_EMAIL);
    for (const key of Object.keys(targetBefore)) {
      if (key === "role") continue;
      if (key === "updated_at") {
        expect(Number(targetAfter[key])).toBeGreaterThanOrEqual(
          Number(targetBefore[key]),
        );
        continue;
      }
      expect(targetAfter[key]).toBe(targetBefore[key]);
    }

    /* The credential row (password hash) is untouched. */
    const accountAfter = await accountRow(targetId);
    expect(accountAfter?.password).toBe(accountBefore?.password);

    /* No other account was modified in any way. */
    const otherAfter = await userRow("second@bootstrap.test");
    expect(otherAfter).toEqual(otherBefore);

    /* Immutable audit row with the promotion snapshot. */
    const completed = await auditRows("owner_bootstrap_completed");
    expect(completed.length).toBe(1);
    expect(completed[0].target_user_id).toBe(targetId);
    const details = JSON.parse(completed[0].details as string);
    expect(details).toMatchObject({
      targetEmail: TARGET_EMAIL,
      fromRole: "customer",
      toRole: "owner",
      mechanism: "env-bootstrap",
    });

    /* Repeat execution — even with the correct secret — is refused. */
    const repeat = await post();
    expect(repeat.status).toBe(409);
    expect((await bodyOf(repeat)).error).toBe("bootstrap_disabled");
    expect((await auditRows("owner_bootstrap_completed")).length).toBe(1);
    expect((await auditRows("owner_bootstrap_refused")).length).toBe(0);
  });

  it("B13: the rate limiter blocks the sixth attempt inside the window", async () => {
    arm();
    const ip = "10.9.9.9";
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await post({ secret: `wrong-${attempt}`, ip });
      expect(response.status).toBe(401);
    }
    const sixth = await post({ ip });
    expect(sixth.status).toBe(429);
    expect((await bodyOf(sixth)).error).toBe("rate_limited");
    const retryAfter = Number(sixth.headers.get("retry-after"));
    expect(retryAfter).toBeGreaterThanOrEqual(1);

    await clearBootstrapRateLimits();
  });

  it("B14: the rate limiter resets after the window and re-reads cleanly", async () => {
    const { enforceOwnerBootstrapRateLimit } = await import(
      "@/db/queries/owner-bootstrap"
    );
    const { getDatabase } = await import("@/db");
    const db = getDatabase();
    const now = Date.now();
    const id = "10.8.8.8";

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const verdict = await enforceOwnerBootstrapRateLimit(db, id, now + attempt);
      expect(verdict).toEqual({ ok: true });
    }
    const blocked = await enforceOwnerBootstrapRateLimit(db, id, now + 5);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);

    /* Window (15 min) elapsed → the counter restarts. */
    const afterWindow = await enforceOwnerBootstrapRateLimit(
      db,
      id,
      now + 16 * 60 * 1000,
    );
    expect(afterWindow).toEqual({ ok: true });
    const row = await scratch.execute({
      sql: "SELECT count FROM rate_limits WHERE key = ?",
      args: [`${id}|/api/owner-bootstrap`],
    });
    expect(Number((row.rows[0] as Record<string, unknown>).count)).toBe(1);

    await clearBootstrapRateLimits();
  });
});
