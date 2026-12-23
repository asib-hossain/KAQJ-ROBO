import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Admin Phase 1 integration suite — drives the REAL hardware-profiles route
 * handlers (app/api/hardware-profiles and app/api/hardware-profiles/[id])
 * against a scratch file database built from the committed migrations,
 * exactly like the existing M1 suites. Never touches production.
 *
 * Real layers under test: requireOwner() → resolveOwnerDecision() (role and
 * ban state re-read from the database on EVERY request) → route handler →
 * parse/validate (db/queries/hardware-profiles.ts) → Drizzle → LibSQL.
 *
 * Only two boundaries are simulated, both following existing repo conventions:
 * - @/lib/email/brevo is mocked in-process (as in every M1 suite) so the
 *   registration/OTP setup needs no SMTP relay, credentials or network.
 * - next/headers `headers()` is replaced by a controllable Headers object,
 *   because outside a running Next.js server there is no request context.
 *   The cookie injected through it is a REAL Better Auth session minted by
 *   auth.handler (POST /api/auth/sign-in/email) — session resolution itself
 *   is not mocked.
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

import type { Auth } from "@/lib/auth";
import * as collectionRoute from "@/app/api/hardware-profiles/route";
import * as itemRoute from "@/app/api/hardware-profiles/[id]/route";

let auth: Auth = null as unknown as Auth;
let getAuth: (typeof import("@/lib/auth"))["getAuth"];
let scratch: import("@libsql/client").Client;

interface CapturedEmail {
  subject: string;
  html: string;
  text: string;
}

const capturedEmails: CapturedEmail[] = [];

/* The verification email renders the code inside a stable data attribute. */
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

const API = "http://localhost:3000/api/hardware-profiles";

function jsonRequest(url: string, method: string, body?: unknown): Request {
  return new Request(url, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const itemContext = (id: string) => ({ params: Promise.resolve({ id }) });

const getList = () => collectionRoute.GET();
const postCreate = (body: unknown) => collectionRoute.POST(jsonRequest(API, "POST", body));
const getId = (id: string) => itemRoute.GET(new Request(`${API}/${id}`), itemContext(id));
const patchId = (id: string, body: unknown) =>
  itemRoute.PATCH(jsonRequest(`${API}/${id}`, "PATCH", body), itemContext(id));
const deleteId = (id: string) =>
  itemRoute.DELETE(new Request(`${API}/${id}`, { method: "DELETE" }), itemContext(id));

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
    new Request("http://localhost:3000/api/auth/sign-in/email", {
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

/** Out-of-band role provisioning — mirrors scripts/provision-owner.mjs. */
async function promoteToOwner(email: string): Promise<void> {
  await scratch.execute({
    sql: "UPDATE users SET role = 'owner' WHERE email = ?",
    args: [email],
  });
}

/** Reads a provisioned actor's user id straight from the scratch database. */
async function userIdFor(email: string): Promise<string> {
  const row = await scratch.execute({
    sql: "SELECT id FROM users WHERE email = ?",
    args: [email],
  });
  return String((row.rows[0] as unknown as { id: unknown }).id);
}

let ownerCookies: string | null = null;
let customerCookies: string | null = null;
let suspendedCookies: string | null = null;

async function ensureActors(): Promise<void> {
  if (ownerCookies) return;
  ownerCookies = await provisionUser("owner@phase1.test", "+8801711000001");
  await promoteToOwner("owner@phase1.test");
  customerCookies = await provisionUser("customer@phase1.test", "+8801711000002");
  suspendedCookies = await provisionUser("suspended@phase1.test", "+8801711000003");
  await promoteToOwner("suspended@phase1.test");
  await scratch.execute({
    sql: "UPDATE users SET banned = 1 WHERE email = ?",
    args: ["suspended@phase1.test"],
  });
}

const validConfig = {
  board: "ESP32-C3",
  display: "1.3-inch SH1106",
  audio: "Speaker",
  touch: true,
  imu: false,
  microphone: false,
  features: ["Face Engine", "Clock"],
  pins: "OLED SDA=4, SCL=5\nTouch=2",
};

const createBody = (name: string, overrides: Record<string, unknown> = {}) => ({
  name,
  config: validConfig,
  ...overrides,
});

let basicId = "";

describe("hardware profiles API — integration (Admin Phase 1)", () => {
  beforeEach(async () => {
    if (auth) return;

    const { createScratchDatabase, TEST_SECRET } = await import("@/tests/helpers/scratch-db");
    const { dbPath, client } = await createScratchDatabase();
    scratch = client;

    process.env.DATABASE_URL = `file:${dbPath}`;
    process.env.BETTER_AUTH_SECRET = TEST_SECRET;
    process.env.BETTER_AUTH_URL = "http://localhost:3000";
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

  it("T01: unauthenticated requests are denied on every operation", async () => {
    await ensureActors();
    actAs(null);

    const list = await getList();
    expect(list.status).toBe(401);
    expect((await errorBody(list)).error).toBe("authentication_required");

    const created = await postCreate(createBody("Nope"));
    expect(created.status).toBe(401);

    const got = await getId("whatever-id");
    expect(got.status).toBe(401);

    const patched = await patchId("whatever-id", { name: "X" });
    expect(patched.status).toBe(401);

    const deleted = await deleteId("whatever-id");
    expect(deleted.status).toBe(401);
  });

  it("T02: customer accounts cannot access any profile operation", async () => {
    await ensureActors();
    actAs(customerCookies);

    const list = await getList();
    expect(list.status).toBe(403);
    expect((await errorBody(list)).error).toBe("forbidden");

    const created = await postCreate(createBody("Nope"));
    expect(created.status).toBe(403);
    expect((await errorBody(created)).error).toBe("forbidden");
  });

  it("T03: a suspended owner is rejected with account_suspended (ban re-read per request)", async () => {
    await ensureActors();
    actAs(suspendedCookies);

    const list = await getList();
    expect(list.status).toBe(403);
    expect((await errorBody(list)).error).toBe("account_suspended");
  });

  it("T04: owner can list profiles (empty database at first)", async () => {
    await ensureActors();
    actAs(ownerCookies);

    const response = await getList();
    expect(response.status).toBe(200);
    const body = (await response.json()) as { items: unknown[] };
    expect(body.items).toEqual([]);
  });

  it("T05: owner can create a profile — server defaults apply and createdBy is the authenticated Owner (server-verified attribution)", async () => {
    await ensureActors();
    actAs(ownerCookies);

    const response = await postCreate(createBody("QUBI Basic"));
    expect(response.status).toBe(201);

    /* PR #11 server contract: the POST route resolves the authenticated
     * Owner via resolveOwnerDecision() and stores that verified userId as
     * attribution; the client never sends createdBy. */
    const ownerId = await userIdFor("owner@phase1.test");
    const item = ((await response.json()) as { item: Record<string, unknown> }).item;
    expect(item.name).toBe("QUBI Basic");
    expect(item.version).toBe(1);
    expect(item.schemaVersion).toBe(1);
    expect(item.isTemplate).toBe(false);
    expect(item.createdBy).toBe(ownerId);
    expect(item.sourceProfileId).toBeNull();
    expect(item.config).toEqual(validConfig);
    basicId = String(item.id);
  });

  it("T06: owner can read a profile by id; unknown ids return 404", async () => {
    await ensureActors();
    actAs(ownerCookies);

    const got = await getId(basicId);
    expect(got.status).toBe(200);
    expect(((await got.json()) as { item: { id: string } }).item.id).toBe(basicId);

    const missing = await getId("does-not-exist-000");
    expect(missing.status).toBe(404);
    expect((await errorBody(missing)).error).toBe("profile_not_found");
  });

  it("T07: owner can update a profile — version and schemaVersion are preserved when PATCH omits them", async () => {
    await ensureActors();
    actAs(ownerCookies);

    const response = await patchId(basicId, {
      name: "QUBI Basic Renamed",
      config: { ...validConfig, audio: "Buzzer" },
    });
    expect(response.status).toBe(200);

    const item = ((await response.json()) as { item: Record<string, unknown> }).item;
    expect(item.name).toBe("QUBI Basic Renamed");
    expect(item.version).toBe(1);
    expect(item.schemaVersion).toBe(1);
    expect((item.config as { audio: string }).audio).toBe("Buzzer");

    const missing = await patchId("does-not-exist-000", { name: "X" });
    expect(missing.status).toBe(404);
  });

  it("T08: template flag round-trips through create and update", async () => {
    await ensureActors();
    actAs(ownerCookies);

    const flagged = await postCreate(createBody("QUBI Template", { isTemplate: true }));
    expect(flagged.status).toBe(201);
    const item = ((await flagged.json()) as { item: { id: string; isTemplate: boolean } }).item;
    expect(item.isTemplate).toBe(true);

    const unflagged = await patchId(item.id, { isTemplate: false });
    expect(unflagged.status).toBe(200);
    expect(((await unflagged.json()) as { item: { isTemplate: boolean } }).item.isTemplate).toBe(false);
  });

  it("T09: owner can duplicate through the supported create path (sourceProfileId lineage)", async () => {
    await ensureActors();
    actAs(ownerCookies);

    const sourceRes = await postCreate(createBody("QUBI Source", { version: 3, description: "base build" }));
    expect(sourceRes.status).toBe(201);
    const source = ((await sourceRes.json()) as { item: Record<string, unknown> }).item;

    const duplicateRes = await postCreate({
      name: "QUBI Source Copy",
      version: 1,
      description: source.description,
      config: validConfig,
      schemaVersion: source.schemaVersion,
      isTemplate: false,
      sourceProfileId: source.id,
    });
    expect(duplicateRes.status).toBe(201);
    const copy = ((await duplicateRes.json()) as { item: Record<string, unknown> }).item;
    expect(copy.sourceProfileId).toBe(source.id);
    expect(copy.version).toBe(1);
    expect(copy.config).toEqual(validConfig);

    /* Both rows exist; the source was not mutated by the duplicate. */
    const list = await getList();
    const items = ((await list.json()) as { items: Array<Record<string, unknown>> }).items;
    const named = items.filter(
      (entry) => entry.name === "QUBI Source" || entry.name === "QUBI Source Copy",
    );
    expect(named).toHaveLength(2);
  });

  it("T10: invalid input is rejected with validation_failed (and raw bad JSON with invalid_json)", async () => {
    await ensureActors();
    actAs(ownerCookies);

    const blankName = await postCreate({ ...createBody("   ") });
    const badConfig = await postCreate({ name: "Bad Config", config: { ...validConfig, touch: "yes" } });
    const missingConfig = await postCreate({ name: "No Config" });
    const longName = await postCreate({ name: "x".repeat(121), config: validConfig });
    for (const response of [blankName, badConfig, missingConfig, longName]) {
      expect(response.status).toBe(400);
      const body = await errorBody(response);
      expect(body.error).toBe("validation_failed");
      expect(typeof body.message).toBe("string");
    }

    const noFields = await patchId(basicId, {});
    expect(noFields.status).toBe(400);
    expect((await errorBody(noFields)).error).toBe("validation_failed");

    const raw = await collectionRoute.POST(
      new Request(API, { method: "POST", headers: { "content-type": "application/json" }, body: "{not-json" }),
    );
    expect(raw.status).toBe(400);
    expect((await errorBody(raw)).error).toBe("invalid_json");
  });

  it("T11: oversized configuration is rejected on create and update", async () => {
    await ensureActors();
    actAs(ownerCookies);

    const bigPins = await postCreate({
      name: "Too Big",
      config: { ...validConfig, pins: "x".repeat(2001) },
    });
    expect(bigPins.status).toBe(400);
    expect((await errorBody(bigPins)).message).toContain("pins");

    const manyFeatures = await postCreate({
      name: "Too Many Features",
      config: { ...validConfig, features: Array.from({ length: 33 }, (_, index) => `Feature ${index}`) },
    });
    expect(manyFeatures.status).toBe(400);

    const bigPatch = await patchId(basicId, {
      config: { ...validConfig, pins: "y".repeat(5000) },
    });
    expect(bigPatch.status).toBe(400);
  });

  it("T12: (name, version) uniqueness is enforced by the database and mapped to HTTP 409 profile_name_version_conflict", async () => {
    await ensureActors();
    actAs(ownerCookies);

    const first = await postCreate(createBody("QUBI Conflict"));
    expect(first.status).toBe(201);

    /* PR #11 server contract: isUniqueConstraintError() walks the
     * drizzle-wrapped cause chain (DrizzleQueryError → LibsqlError →
     * SqliteError), so genuine UNIQUE violations map to
     * 409 profile_name_version_conflict. Unrelated database failures keep
     * surfacing as a generic 500 (pinned by T15). */
    const second = await postCreate(createBody("QUBI Conflict"));
    expect(second.status).toBe(409);
    expect((await errorBody(second)).error).toBe("profile_name_version_conflict");

    /* Integrity still holds: no duplicate row was written. */
    const afterDuplicate = await getList();
    const rows = ((await afterDuplicate.json()) as { items: Array<{ name: string }> }).items;
    expect(rows.filter((row) => row.name === "QUBI Conflict")).toHaveLength(1);

    /* Same name at a NEW version is a legal create (versioned rows coexist). */
    const v2 = await postCreate(createBody("QUBI Conflict", { version: 2 }));
    expect(v2.status).toBe(201);

    /* An update that would rename a v1 row onto an existing (name, v1) pair
     * fails loudly with the same 409 contract — never a silent overwrite of
     * another version. */
    const clash = await patchId(basicId, { name: "QUBI Conflict" });
    expect(clash.status).toBe(409);
    expect((await errorBody(clash)).error).toBe("profile_name_version_conflict");
    const kept = await getId(basicId);
    expect(((await kept.json()) as { item: { name: string } }).item.name).toBe("QUBI Basic Renamed");
  });

  it("T13: the stored createdBy always reflects the authenticated Owner; client-supplied createdBy is ignored", async () => {
    await ensureActors();
    actAs(ownerCookies);

    /* Official Phase 1 client path: identity metadata is never sent. The
     * server attributes the row to the authenticated Owner's verified
     * identity (PR #11 server contract). */
    const ownerId = await userIdFor("owner@phase1.test");
    const clean = await postCreate(createBody("QUBI Clean"));
    expect(clean.status).toBe(201);
    expect(((await clean.json()) as { item: { createdBy: string | null } }).item.createdBy).toBe(ownerId);

    /* Spoof attempt: a client-supplied createdBy matching a REAL user id is
     * ignored outright — parseCreatePayload does not read the field and the
     * route assigns the session identity (PR #11), so the stored attribution
     * is still the authenticated Owner, never the client-supplied value. */
    const customerId = await userIdFor("customer@phase1.test");

    const spoof = await postCreate(createBody("QUBI Spoof", { createdBy: customerId }));
    expect(spoof.status).toBe(201);
    expect(((await spoof.json()) as { item: { createdBy: string | null } }).item.createdBy).toBe(ownerId);
  });

  it("T14: schemaVersion validation cannot be bypassed by the client", async () => {
    await ensureActors();
    actAs(ownerCookies);

    const zero = await postCreate(createBody("QUBI SV0", { schemaVersion: 0 }));
    expect(zero.status).toBe(400);

    const tooHigh = await postCreate(createBody("QUBI SV10001", { schemaVersion: 10001 }));
    expect(tooHigh.status).toBe(400);

    const asString = await postCreate(createBody("QUBI SVStr", { schemaVersion: "1" }));
    expect(asString.status).toBe(400);

    const patchZero = await patchId(basicId, { schemaVersion: 0 });
    expect(patchZero.status).toBe(400);

    /* Omitting the field on update preserves the stored value. */
    const patched = await patchId(basicId, { name: "QUBI Basic Renamed" });
    expect(patched.status).toBe(200);
    expect(((await patched.json()) as { item: { schemaVersion: number } }).item.schemaVersion).toBe(1);
  });

  it("T16: existing validation remains effective on update paths", async () => {
    await ensureActors();
    actAs(ownerCookies);

    const badSensor = await patchId(basicId, { config: { ...validConfig, imu: "nope" } });
    expect(badSensor.status).toBe(400);

    const badVersion = await patchId(basicId, { version: 0 });
    expect(badVersion.status).toBe(400);

    const badTemplate = await patchId(basicId, { isTemplate: "yes" });
    expect(badTemplate.status).toBe(400);

    const longDescription = await patchId(basicId, { description: "x".repeat(501) });
    expect(longDescription.status).toBe(400);

    const longFeature = await postCreate({
      name: "Feature Length",
      config: { ...validConfig, features: ["x".repeat(65)] },
    });
    expect(longFeature.status).toBe(400);
  });

  it("T17: owner can delete a profile; the row disappears and 404s afterwards", async () => {
    await ensureActors();
    actAs(ownerCookies);

    const created = await postCreate(createBody("QUBI Doomed"));
    const doomedId = ((await created.json()) as { item: { id: string } }).item.id;

    const deleted = await deleteId(doomedId);
    expect(deleted.status).toBe(200);
    expect(((await deleted.json()) as { deleted?: boolean }).deleted).toBe(true);

    const gone = await getId(doomedId);
    expect(gone.status).toBe(404);

    const again = await deleteId(doomedId);
    expect(again.status).toBe(404);
  });

  it("T15: database failures do not expose internal details (corrupt stored row → generic 500)", async () => {
    await ensureActors();
    actAs(ownerCookies);

    await scratch.execute({
      sql: "INSERT INTO hardware_profiles (id, name, version, config, schema_version, is_template, created_at, updated_at) VALUES (?, ?, 1, ?, 1, 0, unixepoch(), unixepoch())",
      args: ["corrupt-row-1", "Corrupt Row", "{not-valid-json"],
    });

    try {
      const response = await getList();
      expect(response.status).toBe(500);
      const body = await errorBody(response);
      expect(body.error).toBe("internal_error");
      const serialized = JSON.stringify(body);
      expect(serialized).not.toContain("Corrupt");
      expect(serialized).not.toContain("invalid config");
      expect(serialized).not.toContain("corrupt-row-1");
    } finally {
      await scratch.execute("DELETE FROM hardware_profiles WHERE id = 'corrupt-row-1'");
    }
  });
});
