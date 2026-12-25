import { createClient } from "@libsql/client";
import { and } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as bootstrapRoute from "@/app/api/owner-bootstrap/route";
import { getDatabase, type Database } from "@/db";
import {
  enforceOwnerBootstrapRateLimit,
  ownerPromotionGuardConditions,
  runOwnerBootstrap,
} from "@/db/queries/owner-bootstrap";
import * as schemaModule from "@/db/schema";
import { users } from "@/db/schema";
import type { Auth } from "@/lib/auth";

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
  /** Fake spoofed XFF value sent alongside the trusted header. */
  spoofedXff?: string;
  /** Overrides the trusted platform header name (defaults to x-real-ip). */
  ipHeader?: "x-real-ip" | "x-vercel-forwarded-for" | "none";
  /** Second platform header carrying a DIFFERENT value (priority tests). */
  realIpFallback?: string;
  body?: unknown;
}): Request {
  requestCounter += 1;
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (input?.spoofedXff !== undefined) {
    headers["x-forwarded-for"] = input.spoofedXff;
  }
  const ip = input?.ip ?? `10.7.0.${requestCounter}`;
  const headerName = input?.ipHeader ?? "x-real-ip";
  if (headerName !== "none") {
    headers[headerName] = ip;
  }
  if (input?.realIpFallback !== undefined) {
    headers["x-real-ip"] = input.realIpFallback;
  }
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

  it("B15: a spoofed x-forwarded-for can neither rotate the rate-limit key nor bypass the cap", async () => {
    arm();
    const trustedIp = "10.9.1.1";
    /* Five probes, each with a DIFFERENT spoofed XFF value — the limiter
     * must key them all to the platform-provided trusted header. */
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await post({
        secret: `wrong-${attempt}`,
        ip: trustedIp,
        spoofedXff: `1.2.3.${attempt}`,
      });
      expect(response.status).toBe(401);
    }
    /* Sixth attempt from the same trusted IP → capped, despite a fresh
     * spoofed XFF value on every request. */
    const capped = await post({ ip: trustedIp, spoofedXff: "1.2.3.99" });
    expect(capped.status).toBe(429);
    expect((await bodyOf(capped)).error).toBe("rate_limited");

    /* A different trusted IP is unaffected — the key never came from XFF. */
    const otherIp = await post({ ip: "10.9.1.2", secret: "wrong-too" });
    expect(otherIp.status).toBe(401);

    await clearBootstrapRateLimits();
  });

  it("B16: x-vercel-forwarded-for wins over x-real-ip as the rate-limit key", async () => {
    arm();
    const vercelIp = "10.9.2.1";
    const edgeIp = "10.9.2.2";
    /* Both platform headers present with DIFFERENT values on every probe —
     * only the vercel one may become the key. */
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await post({
        secret: `wrong-${attempt}`,
        ip: vercelIp,
        ipHeader: "x-vercel-forwarded-for",
        realIpFallback: edgeIp,
      });
      expect(response.status).toBe(401);
    }
    /* The vercel-header bucket is capped. */
    const capped = await post({
      ip: vercelIp,
      ipHeader: "x-vercel-forwarded-for",
    });
    expect(capped.status).toBe(429);
    /* ...while the x-real-ip value was never used as a key. */
    const viaEdge = await post({ ip: edgeIp, secret: "wrong-again" });
    expect(viaEdge.status).toBe(401);

    await clearBootstrapRateLimits();
  });

  it("B17: with no trusted platform header every caller shares one bounded bucket", async () => {
    arm();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await post({
        secret: `wrong-${attempt}`,
        ipHeader: "none",
        spoofedXff: `9.9.9.${attempt}`,
      });
      expect(response.status).toBe(401);
    }
    /* Even a fresh spoofed XFF cannot escape the shared "unknown" bucket. */
    const capped = await post({ ipHeader: "none", spoofedXff: "9.9.9.99" });
    expect(capped.status).toBe(429);
    expect(Number(capped.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);

    await clearBootstrapRateLimits();
  });
});

describe("owner bootstrap — TOCTOU + concurrency hardening", () => {
  /**
   * Race-condition coverage for the review findings: every precondition is
   * re-validated INSIDE the promotion transaction on a freshly read row, and
   * the final UPDATE re-encodes all conditions in its WHERE clause.
   *
   * `withMidFlightMutation` simulates an attacker-or-operator write COMMITTED
   * on a second database connection exactly between the pre-transaction
   * lookup and the promotion transaction (the TOCTOU window), by hooking the
   * `transaction` entry point of the drizzle instance the query layer uses.
   */
  beforeEach(async () => {
    disarm();
    await resetBootstrapState();
    await clearBootstrapRateLimits();
    /* The first describe may have promoted the target account (B12/B11);
     * every race test below provisions it fresh through the real API. */
    await scratch.execute({
      sql: "DELETE FROM users WHERE email = ?",
      args: [TARGET_EMAIL],
    });
  });

  type AnyTx = Parameters<Parameters<Database["transaction"]>[0]>[0];

  function withMidFlightMutation(
    db: Database,
    mutation: () => Promise<void>,
  ): Database {
    const bound = db.transaction.bind(db);
    const proxy = Object.create(db) as Database;
    proxy.transaction = ((fn: (tx: AnyTx) => Promise<unknown>) =>
      mutation().then(() =>
        bound(fn),
      ) as unknown) as Database["transaction"];
    return proxy;
  }

  const CANONICAL_TARGET_PHONE = "+8801712345678";

  async function provisionTarget(phone: string): Promise<void> {
    await provisionVerifiedCustomer(TARGET_EMAIL, phone);
    arm();
  }

  it("C01: a suspension committed in the TOCTOU window refuses inside the transaction", async () => {
    await provisionTarget(TARGET_PHONE);
    const db = getDatabase();
    const raceDb = withMidFlightMutation(db, async () => {
      await scratch.execute({
        sql: "UPDATE users SET banned = 1 WHERE email = ?",
        args: [TARGET_EMAIL],
      });
    });

    const before = (await auditRows("owner_bootstrap_refused")).length;
    const outcome = await runOwnerBootstrap(raceDb, {
      ownerEmail: TARGET_EMAIL,
      ownerPhone: CANONICAL_TARGET_PHONE,
    });

    expect(outcome).toEqual({ status: "refused", reason: "target_suspended" });
    expect(await roleFor(TARGET_EMAIL)).toBe("customer");
    expect(await completedFlagValue()).toBeNull();
    const rows = await auditRows("owner_bootstrap_refused");
    expect(rows.length).toBe(before + 1);
    expect(JSON.parse(rows[rows.length - 1].details as string).reason).toBe(
      "target_suspended",
    );
  });

  it("C02: a phone change committed in the TOCTOU window refuses inside the transaction", async () => {
    await provisionTarget(TARGET_PHONE);
    const db = getDatabase();
    const raceDb = withMidFlightMutation(db, async () => {
      await scratch.execute({
        sql: "UPDATE users SET phone = '+8801799999999' WHERE email = ?",
        args: [TARGET_EMAIL],
      });
    });

    const before = (await auditRows("owner_bootstrap_refused")).length;
    const outcome = await runOwnerBootstrap(raceDb, {
      ownerEmail: TARGET_EMAIL,
      ownerPhone: CANONICAL_TARGET_PHONE,
    });

    expect(outcome).toEqual({ status: "refused", reason: "phone_mismatch" });
    expect(await roleFor(TARGET_EMAIL)).toBe("customer");
    const rows = await auditRows("owner_bootstrap_refused");
    expect(rows.length).toBe(before + 1);
    expect(JSON.parse(rows[rows.length - 1].details as string).reason).toBe(
      "phone_mismatch",
    );
  });

  it("C03: a role change committed in the TOCTOU window refuses inside the transaction", async () => {
    await provisionTarget(TARGET_PHONE);
    const db = getDatabase();
    const raceDb = withMidFlightMutation(db, async () => {
      await scratch.execute({
        sql: "UPDATE users SET role = 'admin' WHERE email = ?",
        args: [TARGET_EMAIL],
      });
    });

    const outcome = await runOwnerBootstrap(raceDb, {
      ownerEmail: TARGET_EMAIL,
      ownerPhone: CANONICAL_TARGET_PHONE,
    });

    expect(outcome).toEqual({
      status: "refused",
      reason: "target_not_customer",
    });
    expect(await roleFor(TARGET_EMAIL)).toBe("admin");
    expect(await completedFlagValue()).toBeNull();
  });

  it("C04: un-verifying the email in the TOCTOU window refuses inside the transaction", async () => {
    await provisionTarget(TARGET_PHONE);
    const db = getDatabase();
    const raceDb = withMidFlightMutation(db, async () => {
      await scratch.execute({
        sql: "UPDATE users SET email_verified = 0 WHERE email = ?",
        args: [TARGET_EMAIL],
      });
    });

    const outcome = await runOwnerBootstrap(raceDb, {
      ownerEmail: TARGET_EMAIL,
      ownerPhone: CANONICAL_TARGET_PHONE,
    });

    expect(outcome).toEqual({
      status: "refused",
      reason: "email_not_verified",
    });
    expect(await roleFor(TARGET_EMAIL)).toBe("customer");
    expect(await completedFlagValue()).toBeNull();
  });

  it("C05: an account deleted in the TOCTOU window refuses inside the transaction", async () => {
    await provisionTarget(TARGET_PHONE);
    const db = getDatabase();
    const raceDb = withMidFlightMutation(db, async () => {
      await scratch.execute({
        sql: "DELETE FROM users WHERE email = ?",
        args: [TARGET_EMAIL],
      });
    });

    const before = (await auditRows("owner_bootstrap_refused")).length;
    const outcome = await runOwnerBootstrap(raceDb, {
      ownerEmail: TARGET_EMAIL,
      ownerPhone: CANONICAL_TARGET_PHONE,
    });

    expect(outcome).toEqual({ status: "refused", reason: "account_not_found" });
    const rows = await auditRows("owner_bootstrap_refused");
    expect(rows.length).toBe(before + 1);
    expect(JSON.parse(rows[rows.length - 1].details as string).reason).toBe(
      "account_not_found",
    );
    expect(await completedFlagValue()).toBeNull();
  });

  it("C06: a concurrent promotion winning the race answers already_owner and never double-promotes", async () => {
    await provisionTarget(TARGET_PHONE);
    const db = getDatabase();
    const raceDb = withMidFlightMutation(db, async () => {
      /* The "concurrent" bootstrap already promoted the account and wrote
       * its flag — this invocation must classify, not promote again. */
      await scratch.execute({
        sql: "UPDATE users SET role = 'owner' WHERE email = ?",
        args: [TARGET_EMAIL],
      });
    });

    const outcome = await runOwnerBootstrap(raceDb, {
      ownerEmail: TARGET_EMAIL,
      ownerPhone: CANONICAL_TARGET_PHONE,
    });

    expect(outcome).toEqual({ status: "already_owner" });
    expect(await roleFor(TARGET_EMAIL)).toBe("owner");
    expect(await completedFlagValue()).not.toBeNull();

    const completed = await auditRows("owner_bootstrap_completed");
    expect(completed.length).toBe(1);
    expect(JSON.parse(completed[0].details as string).status).toBe(
      "already_owner",
    );
    expect((await auditRows("owner_bootstrap_refused")).length).toBe(0);

    /* Restore the pristine state for the tests below. */
    await scratch.execute({
      sql: "UPDATE users SET role = 'customer' WHERE email = ?",
      args: [TARGET_EMAIL],
    });
  });

  it("C07: an expired ban no longer counts as suspended (promotion succeeds)", async () => {
    await provisionTarget(TARGET_PHONE);
    const past = Math.floor(Date.now() / 1000) - 3600;
    await scratch.execute({
      sql: "UPDATE users SET banned = 1, ban_expires = ? WHERE email = ?",
      args: [past, TARGET_EMAIL],
    });

    const db = getDatabase();
    const outcome = await runOwnerBootstrap(db, {
      ownerEmail: TARGET_EMAIL,
      ownerPhone: CANONICAL_TARGET_PHONE,
    });

    expect(outcome.status).toBe("promoted");
    expect(await roleFor(TARGET_EMAIL)).toBe("owner");
    expect(await completedFlagValue()).not.toBeNull();

    /* Restore the pristine state for the tests below. */
    await resetBootstrapState();
    await scratch.execute({
      sql: "UPDATE users SET role = 'customer' WHERE email = ?",
      args: [TARGET_EMAIL],
    });
  });

  it("C08: a future ban still counts as suspended (promotion refused)", async () => {
    await provisionTarget(TARGET_PHONE);
    const future = Math.floor(Date.now() / 1000) + 3600;
    await scratch.execute({
      sql: "UPDATE users SET banned = 1, ban_expires = ? WHERE email = ?",
      args: [future, TARGET_EMAIL],
    });

    const db = getDatabase();
    const outcome = await runOwnerBootstrap(db, {
      ownerEmail: TARGET_EMAIL,
      ownerPhone: CANONICAL_TARGET_PHONE,
    });

    expect(outcome).toEqual({ status: "refused", reason: "target_suspended" });
    expect(await roleFor(TARGET_EMAIL)).toBe("customer");
  });

  it("C09: the promotion UPDATE's WHERE clause refuses every non-conforming row state", async () => {
    /* Contract test for the engine-enforced guard: the EXACT production
     * conditions (ownerPromotionGuardConditions) are executed against every
     * adversarial row state — each must affect 0 rows. A distinct phone
     * keeps the guard rows independent of the target account's. */
    const now = new Date();
    const guardEmail = "guard@bootstrap.test";
    const guardPhone = "01712345691"; // canonical: +8801712345691
    const guardInput = {
      ownerEmail: guardEmail,
      ownerPhone: "+8801712345691",
    };

    /* Every mutation is scoped to the guard row — some columns are UNIQUE,
     * so an unscoped UPDATE would collide with other users' rows. */
    const states: Array<{
      name: string;
      mutate: string;
      args?: unknown[];
    }> = [
      {
        name: "suspended (indefinite)",
        mutate: "UPDATE users SET banned = 1 WHERE email = 'guard@bootstrap.test'",
      },
      {
        name: "suspended (future ban expiry)",
        mutate:
          "UPDATE users SET banned = 1, ban_expires = ? WHERE email = 'guard@bootstrap.test'",
        args: [Math.floor(now.getTime() / 1000) + 600],
      },
      {
        name: "phone changed",
        mutate:
          "UPDATE users SET phone = '+8801700999999' WHERE email = 'guard@bootstrap.test'",
      },
      {
        name: "un-verified email",
        mutate:
          "UPDATE users SET email_verified = 0 WHERE email = 'guard@bootstrap.test'",
      },
      {
        name: "role escalated to admin",
        mutate:
          "UPDATE users SET role = 'admin' WHERE email = 'guard@bootstrap.test'",
      },
      {
        name: "identity moved to another email",
        mutate:
          "UPDATE users SET email = 'moved@bootstrap.test' WHERE email = 'guard@bootstrap.test'",
      },
    ];

    for (const state of states) {
      await provisionVerifiedCustomer(guardEmail, guardPhone);
      const id = await userIdFor(guardEmail);
      await scratch.execute({
        sql: state.mutate,
        args: (state.args ?? []) as never[],
      });

      const attempted = await getDatabase()
        .update(users)
        .set({ role: "owner", updatedAt: now })
        .where(
          and(...ownerPromotionGuardConditions(id, guardInput, now)),
        )
        .returning({ id: users.id });

      expect(attempted.length).toBe(0);
      await scratch.execute({
        sql: "DELETE FROM users WHERE email IN ('guard@bootstrap.test', 'moved@bootstrap.test')",
      });
    }

    /* The conforming state updates EXACTLY one row. */
    await provisionVerifiedCustomer(guardEmail, guardPhone);
    const id = await userIdFor(guardEmail);
    const promoted = await getDatabase()
      .update(users)
      .set({ role: "owner", updatedAt: now })
      .where(and(...ownerPromotionGuardConditions(id, guardInput, now)))
      .returning({ id: users.id });
    expect(promoted.length).toBe(1);
    expect(promoted[0].id).toBe(id);
    expect(await roleFor(guardEmail)).toBe("owner");
  });

  it("C10: concurrent rate-limit calls on one connection never lose updates or collide", async () => {
    const db = getDatabase();
    const id = "10.11.11.11";
    const base = Date.now();

    const verdicts = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        enforceOwnerBootstrapRateLimit(db, id, base + i),
      ),
    );

    const ok = verdicts.filter((v) => v.ok).length;
    const blocked = verdicts.filter((v) => !v.ok).length;
    expect(ok).toBe(5);
    expect(blocked).toBe(7);
    for (const verdict of verdicts) {
      if (!verdict.ok) expect(verdict.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    }

    /* Blocked attempts leave the row untouched: the count is exactly the
     * number of admitted attempts. */
    const row = await scratch.execute({
      sql: "SELECT count, last_request FROM rate_limits WHERE key = ?",
      args: [`${id}|/api/owner-bootstrap`],
    });
    expect(Number((row.rows[0] as Record<string, unknown>).count)).toBe(5);

    await clearBootstrapRateLimits();
  });

  it("C11: concurrent rate-limit calls across two connections agree on the cap", async () => {
    const dbA = getDatabase();
    /* A SECOND connection on the same scratch file — real cross-connection
     * contention, not just interleaved statements on one client. */
    const clientB = createClient({ url: process.env.DATABASE_URL ?? "" });
    const dbB = drizzle(clientB, { schema: schemaModule });

    const id = "10.12.12.12";
    const base = Date.now();
    const verdicts = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        enforceOwnerBootstrapRateLimit(
          (i % 2 === 0 ? dbA : dbB) as Database,
          id,
          base + i,
        ),
      ),
    );

    const ok = verdicts.filter((v) => v.ok).length;
    expect(ok).toBe(5);
    expect(verdicts.length - ok).toBe(7);
    for (const verdict of verdicts) {
      if (!verdict.ok) {
        expect(verdict.retryAfterSeconds).toBeGreaterThanOrEqual(1);
      }
    }

    await clientB.close();
    await clearBootstrapRateLimits();
  });
});
