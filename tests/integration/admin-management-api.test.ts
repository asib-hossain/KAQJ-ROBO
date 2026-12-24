import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Auth } from "@/lib/auth";
import { PANEL_PERMISSION_CATALOG } from "@/lib/admin/permissions";
import * as auditRoute from "@/app/api/admin-audit/route";
import * as collectionRoute from "@/app/api/admin-management/route";
import * as itemRoute from "@/app/api/admin-management/[id]/route";
import * as revokeRoute from "@/app/api/admin-management/[id]/revoke/route";
import * as suspendRoute from "@/app/api/admin-management/[id]/suspend/route";
import * as unsuspendRoute from "@/app/api/admin-management/[id]/unsuspend/route";
import * as profilesCollectionRoute from "@/app/api/hardware-profiles/route";
import * as profilesItemRoute from "@/app/api/hardware-profiles/[id]/route";

/**
 * Admin Phase 2 integration suite — drives the REAL Admin Management route
 * handlers (app/api/admin-management, app/api/admin-management/[id]/*,
 * app/api/admin-audit) and the permission-aware hardware-profiles routes
 * against a scratch file database built from the committed migrations
 * (0000 + 0001 + 0002), exactly like the existing suites. Never touches
 * production.
 *
 * Real layers under test: requireOwner()/requirePanelPermission() →
 * resolveOwnerDecision()/resolvePanelPermissionDecision() (role, ban state
 * AND permissions re-read from the database on EVERY request) → Better Auth
 * before-hooks (last-active-Owner guard) → query layer (validation,
 * transactions, immutable audit rows) → Drizzle → LibSQL.
 *
 * The same two boundaries as every M1 suite are simulated:
 * - @/lib/email/brevo is mocked in-process (no SMTP relay or network);
 * - next/headers `headers()` is replaced by a controllable Headers object.
 *   Sessions themselves are REAL — minted by auth.handler sign-in.
 *
 * Tests are written to be order-independent: every mutating scenario works
 * on its own freshly provisioned accounts (the scratch DB accumulates state
 * across tests in the file, like a real deployment accumulates history).
 */

const { sendEmailMock, headersMock } = vi.hoisted(() => ({
  sendEmailMock: vi.fn(),
  headersMock: vi.fn(),
}));

vi.mock("@/lib/email/brevo", () => ({ sendEmail: sendEmailMock }));
vi.mock("next/headers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/headers")>();
  return { ...actual, headers: headersMock };
});

let auth: Auth = null as unknown as Auth;
let getAuth: (typeof import("@/lib/auth"))["getAuth"];
let scratch: import("@libsql/client").Client;

interface CapturedEmail {
  subject: string;
  html: string;
  text: string;
}

const capturedEmails: CapturedEmail[] = [];

function extractCode(html: string): string {
  return html.match(/data-verification-code="(\d{6})"/)?.[1] ?? "";
}

function latestVerificationEmail(): CapturedEmail | undefined {
  const mails = capturedEmails.filter((mail) => mail.subject.includes("Verify"));
  return mails[mails.length - 1];
}

async function clearRateLimits(): Promise<void> {
  await scratch.execute("DELETE FROM rate_limits");
}

const BASE = "http://localhost:3000";
const AM = `${BASE}/api/admin-management`;

function jsonRequest(url: string, method: string, body?: unknown): Request {
  return new Request(url, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const itemContext = (id: string) => ({ params: Promise.resolve({ id }) });

const getList = (query = "") => collectionRoute.GET(new Request(`${AM}${query}`));
const postPromote = (body: unknown) => collectionRoute.POST(jsonRequest(AM, "POST", body));
const getDetail = (id: string) =>
  itemRoute.GET(new Request(`${AM}/${id}`), itemContext(id));
const patchPerms = (id: string, body: unknown) =>
  itemRoute.PATCH(jsonRequest(`${AM}/${id}`, "PATCH", body), itemContext(id));
const postRevoke = (id: string) =>
  revokeRoute.POST(new Request(`${AM}/${id}/revoke`, { method: "POST" }), itemContext(id));
const postSuspend = (id: string, body: unknown) =>
  suspendRoute.POST(jsonRequest(`${AM}/${id}/suspend`, "POST", body), itemContext(id));
const postUnsuspend = (id: string) =>
  unsuspendRoute.POST(new Request(`${AM}/${id}/unsuspend`, { method: "POST" }), itemContext(id));
const getAudit = (query = "") => auditRoute.GET(new Request(`${BASE}/api/admin-audit${query}`));

const profilesList = () => profilesCollectionRoute.GET();
const profilesCreate = (body: unknown) =>
  profilesCollectionRoute.POST(jsonRequest(`${BASE}/api/hardware-profiles`, "POST", body));
const profilesDelete = (id: string) =>
  profilesItemRoute.DELETE(new Request(`${BASE}/api/hardware-profiles/${id}`, { method: "DELETE" }), itemContext(id));

const errorBody = async (response: Response): Promise<{ error?: string; message?: string }> =>
  (await response.json()) as { error?: string; message?: string };

/** Replays a real sign-in's Set-Cookie pair through the mocked headers(). */
function actAs(cookies: string | null): void {
  headersMock.mockImplementation(async () =>
    cookies ? new Headers({ cookie: cookies }) : new Headers(),
  );
}

async function cookiesFrom(response: Response): Promise<string> {
  const getSetCookie = response.headers.getSetCookie?.bind(response.headers);
  const raw = typeof getSetCookie === "function" ? getSetCookie() : [response.headers.get("set-cookie") ?? ""];
  const pairs = raw
    .filter(Boolean)
    .map((cookie) => cookie.split(";")[0].trim())
    .filter(Boolean);
  return pairs.join("; ");
}

/** Real HTTP credential sign-in — the session cookie is minted by Better Auth. */
async function signInCookies(email: string, password: string): Promise<string> {
  await clearRateLimits();
  const response = await auth.handler(
    new Request(`${BASE}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    }),
  );
  expect(response.status).toBe(200);
  const cookies = await cookiesFrom(response);
  expect(cookies).toContain("session_token=");
  return cookies;
}

/** Registers + verifies a customer through the real server API, then signs in. */
async function provisionUser(email: string, phone: string): Promise<string> {
  await clearRateLimits();
  await auth.api.signUpEmail({
    body: {
      name: "Test User",
      email,
      phone,
      password: "passw0rd1",
      confirmPassword: "passw0rd1",
    } as never,
  });
  const code = extractCode(latestVerificationEmail()?.html ?? "");
  expect(code).toMatch(/^\d{6}$/);
  await clearRateLimits();
  const verified = await auth.api.verifyEmailOTP({ body: { email, otp: code } });
  expect((verified as { status?: boolean }).status).toBe(true);
  return signInCookies(email, "passw0rd1");
}

/** Fresh verified customer with cookies + userId (per-test isolation). */
async function createVerifiedCustomer(prefix: string, phone: string): Promise<{ cookies: string; id: string; email: string }> {
  const email = `${prefix}@rbac.test`;
  const cookies = await provisionUser(email, phone);
  return { cookies, id: await userIdFor(email), email };
}

/** Registers WITHOUT verifying — the account stays pending email verification. */
async function provisionUnverifiedUser(email: string, phone: string): Promise<void> {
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

/** Out-of-band role provisioning — mirrors scripts/provision-owner.mjs. */
async function promoteToOwner(email: string): Promise<void> {
  await scratch.execute({
    sql: "UPDATE users SET role = 'owner' WHERE email = ?",
    args: [email],
  });
}

async function userIdFor(email: string): Promise<string> {
  const row = await scratch.execute({
    sql: "SELECT id FROM users WHERE email = ?",
    args: [email],
  });
  return String((row.rows[0] as unknown as { id: unknown }).id);
}

async function roleFor(email: string): Promise<string> {
  const row = await scratch.execute({
    sql: "SELECT role FROM users WHERE email = ?",
    args: [email],
  });
  return String((row.rows[0] as unknown as { role: unknown }).role);
}

async function storedPermissionsFor(userId: string): Promise<string | null> {
  const row = await scratch.execute({
    sql: "SELECT permissions FROM admin_permissions WHERE user_id = ?",
    args: [userId],
  });
  if (row.rows.length === 0) return null;
  return String((row.rows[0] as unknown as { permissions: unknown }).permissions);
}

async function auditCountFor(targetId: string, action: string): Promise<number> {
  const row = await scratch.execute({
    sql: "SELECT COUNT(*) AS n FROM admin_audit_logs WHERE target_user_id = ? AND action = ?",
    args: [targetId, action],
  });
  return Number((row.rows[0] as unknown as { n: unknown }).n);
}

let ownerCookies: string | null = null;
let ownerId = "";
let adminCookies: string | null = null;
let adminId = "";

async function ensureActors(): Promise<void> {
  if (ownerCookies) return;

  ownerCookies = await provisionUser("owner@rbac.test", "+8801790000001");
  await promoteToOwner("owner@rbac.test");
  ownerId = await userIdFor("owner@rbac.test");

  adminCookies = await provisionUser("admin@rbac.test", "+8801790000003");
  adminId = await userIdFor("admin@rbac.test");
}

/**
 * Makes the shared admin@rbac.test account an admin (idempotent — the scratch
 * DB accumulates state across tests, like a real deployment accumulates
 * history). Promotion goes through the REAL Owner API.
 */
async function ensureAdminRole(): Promise<void> {
  const row = await scratch.execute({
    sql: "SELECT role FROM users WHERE id = ?",
    args: [adminId],
  });
  const role = String((row.rows[0] as unknown as { role: unknown }).role);
  if (role !== "admin") {
    actAs(ownerCookies);
    const promoted = await postPromote({ userId: adminId });
    expect([201, 409]).toContain(promoted.status);
  }
}

const profileConfig = {
  board: "ESP32-C3",
  display: "1.3-inch SH1106",
  audio: "Speaker",
  touch: true,
  imu: false,
  microphone: false,
  features: [] as string[],
  pins: "",
};

describe("admin management API — integration (Admin Phase 2)", () => {
  beforeEach(async () => {
    if (auth) return;

    const { createScratchDatabase, TEST_SECRET } = await import("@/tests/helpers/scratch-db");
    const { dbPath, client } = await createScratchDatabase();
    scratch = client;

    process.env.DATABASE_URL = `file:${dbPath}`;
    process.env.BETTER_AUTH_SECRET = TEST_SECRET;
    process.env.BETTER_AUTH_URL = BASE;
    delete process.env.ENABLE_GOOGLE_OAUTH;
    delete process.env.DATABASE_AUTH_TOKEN;

    /* No SMTP relay, credentials or network can ever be reached. */
    sendEmailMock.mockImplementation(
      async (input: { subject: string; html: string; text: string }) => {
        capturedEmails.push({ subject: input.subject, html: input.html, text: input.text });
        return { ok: true, messageId: "captured" };
      },
    );

    ({ getAuth } = await import("@/lib/auth"));
    auth = getAuth();
  });

  it("M01: unauthenticated requests are denied on every admin-management endpoint", async () => {
    await ensureActors();
    actAs(null);

    const list = await getList();
    expect(list.status).toBe(401);
    expect((await errorBody(list)).error).toBe("authentication_required");

    const promote = await postPromote({ userId: "anything" });
    expect(promote.status).toBe(401);

    const detail = await getDetail(adminId);
    expect(detail.status).toBe(401);

    const patch = await patchPerms(adminId, { permissions: ["dashboard.view"] });
    expect(patch.status).toBe(401);

    const revoke = await postRevoke(adminId);
    expect(revoke.status).toBe(401);

    const suspend = await postSuspend(adminId, {});
    expect(suspend.status).toBe(401);

    const unsuspend = await postUnsuspend(adminId);
    expect(unsuspend.status).toBe(401);

    const audit = await getAudit();
    expect(audit.status).toBe(401);
    expect((await errorBody(audit)).error).toBe("authentication_required");
  });

  it("M02: customer accounts cannot access any Admin Management API (no IDOR)", async () => {
    await ensureActors();
    const customer = await createVerifiedCustomer("plain", "+8801790000002");
    actAs(customer.cookies);

    const list = await getList();
    expect(list.status).toBe(403);
    expect((await errorBody(list)).error).toBe("forbidden");

    /* Even when the customer guesses real account ids, every operation is denied. */
    const promote = await postPromote({ userId: customer.id });
    expect(promote.status).toBe(403);
    expect((await errorBody(promote)).error).toBe("forbidden");

    const detail = await getDetail(ownerId);
    expect(detail.status).toBe(403);

    const patch = await patchPerms(adminId, { permissions: ["dashboard.view"] });
    expect(patch.status).toBe(403);

    const revoke = await postRevoke(adminId);
    expect(revoke.status).toBe(403);

    const suspend = await postSuspend(ownerId, { reason: "x" });
    expect(suspend.status).toBe(403);

    const audit = await getAudit();
    expect(audit.status).toBe(403);
    expect((await errorBody(audit)).error).toBe("forbidden");
  });

  it("M03: owner can promote a VERIFIED customer — new admin starts with NO permissions and the change is audit-logged", async () => {
    await ensureActors();
    actAs(ownerCookies);

    const target = await createVerifiedCustomer("promote", "+8801790000010");

    const before = await getList("?role=admin");
    const adminCountBefore = ((await before.json()) as { counts: { admin: number } }).counts.admin;

    const promote = await postPromote({ userId: target.id });
    expect(promote.status).toBe(201);
    const item = ((await promote.json()) as { item: Record<string, unknown> }).item;
    expect(item.role).toBe("admin");
    expect(item.email).toBe(target.email);
    expect(item.emailVerified).toBe(true);
    /* Default rule: new admins receive no permissions until the Owner assigns them. */
    expect(item.admin).toEqual({
      permissions: [],
      grantedBy: ownerId,
      grantedAt: expect.any(String),
      updatedAt: expect.any(String),
    });

    /* Database state: role changed, permission row created empty, audit written. */
    expect(await roleFor(target.email)).toBe("admin");
    expect(await storedPermissionsFor(target.id)).toBe("[]");
    expect(await auditCountFor(target.id, "admin_promoted")).toBe(1);

    /* Audit attribution: the promotion actor is the authenticated Owner. */
    const auditRows = await scratch.execute({
      sql: "SELECT actor_id, details FROM admin_audit_logs WHERE target_user_id = ? AND action = 'admin_promoted'",
      args: [target.id],
    });
    expect(String((auditRows.rows[0] as unknown as { actor_id: unknown }).actor_id)).toBe(ownerId);
    const details = JSON.parse(
      String((auditRows.rows[0] as unknown as { details: unknown }).details),
    ) as Record<string, unknown>;
    expect(details.actorEmail).toBe("owner@rbac.test");
    expect(details.targetEmail).toBe(target.email);
    expect(details.fromRole).toBe("customer");
    expect(details.toRole).toBe("admin");

    const after = await getList("?role=admin");
    expect(((await after.json()) as { counts: { admin: number } }).counts.admin).toBe(adminCountBefore + 1);

    /* Admin Management stays Owner-only even for the freshly minted admin. */
    actAs(target.cookies);
    const list = await getList();
    expect(list.status).toBe(403);
  });

  it("M04: owner can update an admin's permissions — whitelisted keys, canonical order, audit before/after", async () => {
    await ensureActors();
    actAs(ownerCookies);

    const target = await createVerifiedCustomer("perms", "+8801790000011");
    expect((await postPromote({ userId: target.id })).status).toBe(201);

    const patch = await patchPerms(target.id, {
      permissions: ["hardwareProfiles.edit", "dashboard.view", "auditLogs.view", "hardwareProfiles.edit"],
    });
    expect(patch.status).toBe(200);
    const item = ((await patch.json()) as { item: { admin: { permissions: string[] } } }).item;
    /* Canonical catalog order regardless of input order; duplicates removed. */
    expect(item.admin.permissions).toEqual([
      "dashboard.view",
      "hardwareProfiles.edit",
      "auditLogs.view",
    ]);
    expect(await storedPermissionsFor(target.id)).toBe(
      JSON.stringify(["dashboard.view", "hardwareProfiles.edit", "auditLogs.view"]),
    );
    expect(await auditCountFor(target.id, "admin_permissions_updated")).toBe(1);

    /* Audit records the permission transition explicitly. */
    const auditRows = await scratch.execute({
      sql: "SELECT details FROM admin_audit_logs WHERE target_user_id = ? AND action = 'admin_permissions_updated'",
      args: [target.id],
    });
    const details = JSON.parse(
      String((auditRows.rows[0] as unknown as { details: unknown }).details),
    ) as { permissionsBefore: string[]; permissionsAfter: string[] };
    expect(details.permissionsBefore).toEqual([]);
    expect(details.permissionsAfter).toEqual(["dashboard.view", "hardwareProfiles.edit", "auditLogs.view"]);

    /* Clearing every permission is legal (and audit-logged). */
    const clear = await patchPerms(target.id, { permissions: [] });
    expect(clear.status).toBe(200);
    expect(((await clear.json()) as { item: { admin: { permissions: string[] } } }).item.admin.permissions).toEqual([]);
    expect(await auditCountFor(target.id, "admin_permissions_updated")).toBe(2);
  });

  it("M05: owner can revoke admin access — role reverted, permissions deleted, audit written, access gone", async () => {
    await ensureActors();
    actAs(ownerCookies);

    const target = await createVerifiedCustomer("revoke", "+8801790000012");
    expect((await postPromote({ userId: target.id })).status).toBe(201);
    const grant = await patchPerms(target.id, { permissions: ["hardwareProfiles.view"] });
    expect(grant.status).toBe(200);

    /* Sanity: the admin can currently read profiles. */
    actAs(target.cookies);
    const beforeRevoke = await profilesList();
    expect(beforeRevoke.status).toBe(200);

    /* Revoke as Owner. */
    actAs(ownerCookies);
    const revoke = await postRevoke(target.id);
    expect(revoke.status).toBe(200);
    const item = ((await revoke.json()) as { item: Record<string, unknown> }).item;
    expect(item.role).toBe("customer");
    expect(item.admin).toBeNull();

    expect(await roleFor(target.email)).toBe("customer");
    expect(await storedPermissionsFor(target.id)).toBeNull();
    expect(await auditCountFor(target.id, "admin_revoked")).toBe(1);

    /* Enforcement proof: the same session now gets 403 on the panel API. */
    actAs(target.cookies);
    const afterRevoke = await profilesList();
    expect(afterRevoke.status).toBe(403);
    expect((await errorBody(afterRevoke)).error).toBe("forbidden");
  });

  it("M06: an UNVERIFIED customer cannot be promoted (email verification stays mandatory)", async () => {
    await ensureActors();
    actAs(ownerCookies);

    const email = "unverified@rbac.test";
    await provisionUnverifiedUser(email, "+8801790000013");
    const targetId = await userIdFor(email);

    const promote = await postPromote({ userId: targetId });
    expect(promote.status).toBe(409);
    expect((await errorBody(promote)).error).toBe("email_not_verified");

    /* Nothing changed: still a customer, no permission row, no audit row. */
    expect(await roleFor(email)).toBe("customer");
    expect(await storedPermissionsFor(targetId)).toBeNull();
    expect(await auditCountFor(targetId, "admin_promoted")).toBe(0);
  });

  it("M07: an admin cannot promote anyone (including themselves) to admin", async () => {
    await ensureActors();
    const target = await createVerifiedCustomer("escalate-target", "+8801790000014");
    actAs(adminCookies);

    const promoteOther = await postPromote({ userId: target.id });
    expect(promoteOther.status).toBe(403);
    expect((await errorBody(promoteOther)).error).toBe("forbidden");

    const promoteSelf = await postPromote({ userId: adminId });
    expect(promoteSelf.status).toBe(403);

    /* The server state is untouched by both attempts. */
    expect(await roleFor(target.email)).toBe("customer");
    expect(await auditCountFor(target.id, "admin_promoted")).toBe(0);
  });

  it("M08: an admin cannot change Owner permissions or read managed-account detail", async () => {
    await ensureActors();
    actAs(adminCookies);

    const patchOwner = await patchPerms(ownerId, { permissions: ["dashboard.view"] });
    expect(patchOwner.status).toBe(403);
    expect((await errorBody(patchOwner)).error).toBe("forbidden");

    const detailOwner = await getDetail(ownerId);
    expect(detailOwner.status).toBe(403);

    /* The Owner row itself remains untouched. */
    expect(await roleFor("owner@rbac.test")).toBe("owner");
    expect(await storedPermissionsFor(ownerId)).toBeNull();
  });

  it("M09: an admin cannot escalate their own permissions (self-edit is impossible)", async () => {
    await ensureActors();
    actAs(ownerCookies);
    await ensureAdminRole();
    const grant = await patchPerms(adminId, { permissions: ["dashboard.view"] });
    expect(grant.status).toBe(200);

    /* The admin tries to grant themselves EVERY catalog permission. */
    actAs(adminCookies);
    const escalate = await patchPerms(adminId, {
      permissions: PANEL_PERMISSION_CATALOG.map((entry) => entry.key),
    });
    expect(escalate.status).toBe(403);
    expect((await errorBody(escalate)).error).toBe("forbidden");

    /* The audit trail is equally out of reach for a viewer-less admin. */
    const audit = await getAudit();
    expect(audit.status).toBe(403);

    /* Stored permissions are unchanged. */
    expect(await storedPermissionsFor(adminId)).toBe(JSON.stringify(["dashboard.view"]));
  });

  it("M10: the LAST ACTIVE OWNER cannot be demoted, banned or removed — on any surface", async () => {
    await ensureActors();
    actAs(ownerCookies);

    /* a) Admin Management API refuses owner targets outright. */
    const revokeOwner = await postRevoke(ownerId);
    expect(revokeOwner.status).toBe(409);
    expect((await errorBody(revokeOwner)).error).toBe("cannot_modify_owner");

    const suspendOwner = await postSuspend(ownerId, { reason: "nope" });
    expect(suspendOwner.status).toBe(409);
    expect((await errorBody(suspendOwner)).error).toBe("cannot_modify_owner");

    /* b) Better Auth set-role: demoting the single active Owner is blocked. */
    await clearRateLimits();
    const demote = await auth.handler(
      new Request(`${BASE}/api/auth/admin/set-role`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: ownerCookies ?? "" },
        body: JSON.stringify({ userId: ownerId, role: "customer" }),
      }),
    );
    expect(demote.status).toBe(403);
    expect(((await demote.json()) as { message?: string }).message).toBe("last_active_owner_protected");
    expect(await roleFor("owner@rbac.test")).toBe("owner");

    /* c) Banning the single active Owner is blocked. */
    await clearRateLimits();
    const ban = await auth.handler(
      new Request(`${BASE}/api/auth/admin/ban-user`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: ownerCookies ?? "" },
        body: JSON.stringify({ userId: ownerId, banReason: "nope" }),
      }),
    );
    expect(ban.status).toBe(403);
    expect(((await ban.json()) as { message?: string }).message).toBe("last_active_owner_protected");

    /* d) Removing the single active Owner is blocked. */
    await clearRateLimits();
    const remove = await auth.handler(
      new Request(`${BASE}/api/auth/admin/remove-user`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: ownerCookies ?? "" },
        body: JSON.stringify({ userId: ownerId }),
      }),
    );
    expect(remove.status).toBe(403);
    expect(((await remove.json()) as { message?: string }).message).toBe("last_active_owner_protected");

    /* e) With a SECOND active owner, demoting one of them is allowed… */
    const second = await createVerifiedCustomer("second-owner", "+8801790000015");
    await promoteToOwner(second.email);
    expect(await roleFor(second.email)).toBe("owner");

    await clearRateLimits();
    const demoteSecond = await auth.handler(
      new Request(`${BASE}/api/auth/admin/set-role`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: ownerCookies ?? "" },
        body: JSON.stringify({ userId: second.id, role: "customer" }),
      }),
    );
    expect(demoteSecond.status).toBe(200);
    expect(await roleFor(second.email)).toBe("customer");

    /* …and the protection resumes for the remaining single owner. */
    await clearRateLimits();
    const demoteLast = await auth.handler(
      new Request(`${BASE}/api/auth/admin/set-role`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: ownerCookies ?? "" },
        body: JSON.stringify({ userId: ownerId, role: "customer" }),
      }),
    );
    expect(demoteLast.status).toBe(403);
    expect(((await demoteLast.json()) as { message?: string }).message).toBe("last_active_owner_protected");
  });

  it("M11: suspend/unsuspend round-trip — sessions revoked immediately, then restorable", async () => {
    await ensureActors();
    actAs(ownerCookies);
    await ensureAdminRole();
    const grant = await patchPerms(adminId, { permissions: ["hardwareProfiles.view", "auditLogs.view"] });
    expect(grant.status).toBe(200);

    actAs(adminCookies);
    expect((await profilesList()).status).toBe(200);

    actAs(ownerCookies);
    const suspend = await postSuspend(adminId, { reason: "investigation" });
    expect(suspend.status).toBe(200);
    const item = ((await suspend.json()) as { item: { banned: boolean; banReason: string | null } }).item;
    expect(item.banned).toBe(true);
    expect(item.banReason).toBe("investigation");

    /* Sessions were revoked with the suspension. */
    const sessionRows = await scratch.execute({
      sql: "SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?",
      args: [adminId],
    });
    expect(Number((sessionRows.rows[0] as unknown as { n: unknown }).n)).toBe(0);

    /* The old cookie no longer resolves to anything (fail-closed 401). */
    actAs(adminCookies);
    const stale = await profilesList();
    expect(stale.status).toBe(401);
    expect((await errorBody(stale)).error).toBe("authentication_required");

    /* Unsuspend restores the admin (permissions unchanged) and access works again. */
    actAs(ownerCookies);
    const unsuspend = await postUnsuspend(adminId);
    expect(unsuspend.status).toBe(200);
    expect(await storedPermissionsFor(adminId)).toBe(
      JSON.stringify(["hardwareProfiles.view", "auditLogs.view"]),
    );
    expect(await auditCountFor(adminId, "admin_suspended")).toBe(1);
    expect(await auditCountFor(adminId, "admin_unsuspended")).toBe(1);

    const freshCookies = await signInCookies("admin@rbac.test", "passw0rd1");
    /* The pre-suspension cookie is dead — keep the shared handle fresh for
     * later tests (M12/M13 continue as this admin). */
    adminCookies = freshCookies;
    actAs(freshCookies);
    expect((await profilesList()).status).toBe(200);
    const audit = await getAudit();
    expect(audit.status).toBe(200);
  });

  it("M12: hardware-profile authorization is permission-aware — admins need explicit grants, owners always pass", async () => {
    await ensureActors();
    actAs(ownerCookies);
    await ensureAdminRole();
    /* Deterministic starting point: strip every permission first. */
    const cleared = await patchPerms(adminId, { permissions: [] });
    expect(cleared.status).toBe(200);

    actAs(adminCookies);

    /* Zero permissions → everything denied. */
    expect((await profilesList()).status).toBe(403);
    const deniedCreate = await profilesCreate({ name: "Admin Denied", config: profileConfig });
    expect(deniedCreate.status).toBe(403);
    expect((await errorBody(deniedCreate)).error).toBe("forbidden");

    /* Owner grants the full hardware-profile module. */
    actAs(ownerCookies);
    const grant = await patchPerms(adminId, {
      permissions: ["hardwareProfiles.view", "hardwareProfiles.create", "hardwareProfiles.edit", "hardwareProfiles.delete"],
    });
    expect(grant.status).toBe(200);

    /* The admin can now use the module — with server-verified attribution. */
    actAs(adminCookies);
    const list = await profilesList();
    expect(list.status).toBe(200);
    const created = await profilesCreate({ name: "Admin Made", config: { ...profileConfig, board: "ESP32-S3" } });
    expect(created.status).toBe(201);
    const made = ((await created.json()) as { item: { id: string; createdBy: string | null } }).item;
    expect(made.createdBy).toBe(adminId);

    const removed = await profilesDelete(made.id);
    expect(removed.status).toBe(200);

    /* A second admin with view-only gets reads but no writes. */
    actAs(ownerCookies);
    const viewer = await createVerifiedCustomer("viewer", "+8801790000016");
    expect((await postPromote({ userId: viewer.id })).status).toBe(201);
    expect((await patchPerms(viewer.id, { permissions: ["hardwareProfiles.view"] })).status).toBe(200);

    actAs(viewer.cookies);
    expect((await profilesList()).status).toBe(200);
    const denied = await profilesCreate({ name: "Viewer Denied", config: profileConfig });
    expect(denied.status).toBe(403);
    expect((await errorBody(denied)).error).toBe("forbidden");
  });

  it("M13: the audit API is readable by the Owner and by admins with auditLogs.view only", async () => {
    await ensureActors();
    actAs(ownerCookies);
    await ensureAdminRole();
    const grant = await patchPerms(adminId, { permissions: ["auditLogs.view"] });
    expect(grant.status).toBe(200);

    /* Admin with auditLogs.view can read the trail. */
    actAs(adminCookies);
    const allowed = await getAudit();
    expect(allowed.status).toBe(200);
    const items = ((await allowed.json()) as { items: Array<{ action: string; targetUserId: string | null }> }).items;
    expect(items.length).toBeGreaterThan(0);
    expect(items.some((entry) => entry.action === "admin_permissions_updated" && entry.targetUserId === adminId)).toBe(true);

    /* Filtering works: per-target and per-action (the M11 suspend pair). */
    const filtered = await getAudit(`?userId=${adminId}&action=admin_suspended`);
    const filteredItems = ((await filtered.json()) as { items: unknown[] }).items;
    expect(filteredItems.length).toBe(1);

    /* Invalid filters are rejected with 400. */
    expect((await getAudit("?action=made_up_action")).status).toBe(400);
    expect((await getAudit("?userId=bad%20id!")).status).toBe(400);
    expect((await getAudit("?limit=0")).status).toBe(400);
    expect((await getAudit("?limit=201")).status).toBe(400);

    /* A second admin WITHOUT auditLogs.view is denied. */
    actAs(ownerCookies);
    const noview = await createVerifiedCustomer("noview", "+8801790000017");
    expect((await postPromote({ userId: noview.id })).status).toBe(201);
    actAs(noview.cookies);
    const denied = await getAudit();
    expect(denied.status).toBe(403);
    expect((await errorBody(denied)).error).toBe("forbidden");
  });

  it("M14: search and filters return managed-account data with correct role counts", async () => {
    await ensureActors();
    actAs(ownerCookies);

    const byEmail = await getList("?search=owner%40rbac.test");
    expect(byEmail.status).toBe(200);
    const emailItems = ((await byEmail.json()) as { items: Array<{ email: string }> }).items;
    expect(emailItems.map((entry) => entry.email)).toContain("owner@rbac.test");

    const byIdPrefix = await getList(`?search=${adminId.slice(0, 8)}`);
    const idItems = ((await byIdPrefix.json()) as { items: Array<{ id: string }> }).items;
    expect(idItems.some((entry) => entry.id === adminId)).toBe(true);

    const owners = await getList("?role=owner");
    const ownerItems = ((await owners.json()) as { items: Array<{ role: string; email: string }> }).items;
    expect(ownerItems.length).toBeGreaterThan(0);
    expect(ownerItems.every((entry) => entry.role === "owner")).toBe(true);
    expect(ownerItems.map((entry) => entry.email)).toContain("owner@rbac.test");

    const all = await getList();
    const allBody = (await all.json()) as { counts: { owner: number; admin: number; customer: number } };
    const ownersInDb = await scratch.execute("SELECT COUNT(*) AS n FROM users WHERE role = 'owner'");
    const adminsInDb = await scratch.execute("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'");
    expect(allBody.counts.owner).toBe(Number((ownersInDb.rows[0] as unknown as { n: unknown }).n));
    expect(allBody.counts.admin).toBe(Number((adminsInDb.rows[0] as unknown as { n: unknown }).n));

    expect((await getList("?role=superadmin")).status).toBe(400);
    expect((await getList(`?search=${"x".repeat(101)}`)).status).toBe(400);
  });

  it("M15: state conflicts are explicit 409/404 codes; validation failures are 400", async () => {
    await ensureActors();
    actAs(ownerCookies);

    const target = await createVerifiedCustomer("conflict", "+8801790000018");
    expect((await postPromote({ userId: target.id })).status).toBe(201);

    /* Already an admin. */
    const again = await postPromote({ userId: target.id });
    expect(again.status).toBe(409);
    expect((await errorBody(again)).error).toBe("already_admin");

    /* Owner targets are refused everywhere. */
    const promoteOwner = await postPromote({ userId: ownerId });
    expect(promoteOwner.status).toBe(409);
    expect((await errorBody(promoteOwner)).error).toBe("cannot_modify_owner");

    const patchOwner = await patchPerms(ownerId, { permissions: ["dashboard.view"] });
    expect(patchOwner.status).toBe(409);
    expect((await errorBody(patchOwner)).error).toBe("cannot_modify_owner");

    /* Unknown target → uniform 404. */
    const missing = await postPromote({ userId: "does-not-exist-000" });
    expect(missing.status).toBe(404);
    expect((await errorBody(missing)).error).toBe("target_not_found");
    const missingDetail = await getDetail("does-not-exist-000");
    expect(missingDetail.status).toBe(404);

    /* Permission operations on customer rows → target_not_admin. */
    const plain = await createVerifiedCustomer("plain2", "+8801790000019");
    const patchCustomer = await patchPerms(plain.id, { permissions: ["dashboard.view"] });
    expect(patchCustomer.status).toBe(409);
    expect((await errorBody(patchCustomer)).error).toBe("target_not_admin");
    const revokeCustomer = await postRevoke(plain.id);
    expect(revokeCustomer.status).toBe(409);
    expect((await errorBody(revokeCustomer)).error).toBe("target_not_admin");

    /* Validation failures. */
    expect((await postPromote({ nope: true })).status).toBe(400);
    expect((await patchPerms(target.id, { permissions: ["made.up.key"] })).status).toBe(400);
    expect((await patchPerms(target.id, { permissions: "dashboard.view" })).status).toBe(400);
    const raw = await collectionRoute.POST(
      new Request(AM, { method: "POST", headers: { "content-type": "application/json" }, body: "{not-json" }),
    );
    expect(raw.status).toBe(400);
    expect((await errorBody(raw)).error).toBe("invalid_json");
    expect((await postSuspend(target.id, { reason: "x".repeat(301) })).status).toBe(400);
  });
});
