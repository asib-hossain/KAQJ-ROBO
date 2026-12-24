import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Client } from "@libsql/client";
import type { Auth } from "@/lib/auth";

/**
 * Hardware-profile API integration suite (follow-up fixes 1 + 2).
 *
 * Exercises the REAL route handlers end to end: real Better Auth session
 * resolution, real database-backed owner authorization
 * (`resolveOwnerDecision`), the real Drizzle-over-libSQL query layer and a
 * scratch file database built from the committed migrations. Only two
 * boundaries are mocked in-process:
 *   - `next/headers` — request-context plumbing, fed the captured session
 *     cookie of a real signed-in user;
 *   - `@/lib/email/brevo` — no SMTP relay or credentials are ever touched.
 *
 * Fix 1: POST attribution (`createdBy`) must come from the authenticated
 * Owner's verified identity, never from the request body.
 * Fix 2: unique (name, version) violations — which the installed stack wraps
 * inside nested error `cause`s — must classify as HTTP 409, not 500.
 */

const { headersMock, sendEmailMock } = vi.hoisted(() => ({
  headersMock: vi.fn<() => Promise<Headers>>(),
  sendEmailMock: vi.fn(),
}));

vi.mock("next/headers", () => ({ headers: headersMock }));
vi.mock("@/lib/email/brevo", () => ({ sendEmail: sendEmailMock }));

let auth: Auth = null as unknown as Auth;
let scratch: Client = null as unknown as Client;
let postHandler: (request: Request) => Promise<Response> = null as unknown as (
  request: Request,
) => Promise<Response>;
let getAuth: (typeof import("@/lib/auth"))["getAuth"];

const capturedEmails: Array<{ subject: string }> = [];

const OWNER_EMAIL = "owner-hp@kaqj.test";
const CUSTOMER_EMAIL = "customer-hp@kaqj.test";
const TEST_PASSWORD = "passw0rd-hp1";

let ownerUserId = "";
let customerUserId = "";
let ownerCookie = "";
let customerCookie = "";

beforeEach(async () => {
  if (auth) return; /* Setup runs once per process; tests share the scratch DB. */

  const { createScratchDatabase, TEST_SECRET } = await import("@/tests/helpers/scratch-db");
  const { dbPath, client } = await createScratchDatabase();
  scratch = client;

  process.env.DATABASE_URL = `file:${dbPath}`;
  process.env.BETTER_AUTH_SECRET = TEST_SECRET;
  process.env.BETTER_AUTH_URL = "http://localhost:3000";
  delete process.env.ENABLE_GOOGLE_OAUTH;
  delete process.env.DATABASE_AUTH_TOKEN;

  /* The email module is fully mocked: captured, never sent. */
  sendEmailMock.mockImplementation(
    async (input: { subject: string }) => {
      capturedEmails.push({ subject: input.subject });
      return { ok: true, messageId: "captured" };
    },
  );

  ({ getAuth } = await import("@/lib/auth"));
  auth = getAuth();

  /* Import the route only after the environment is pinned, so the lazy
   * database connection resolves against the scratch DB. */
  const route = await import("@/app/api/hardware-profiles/route");
  postHandler = route.POST;

  ownerUserId = await provisionVerifiedUser(OWNER_EMAIL, "Owner Ada", "+8801712000111", "owner");
  customerUserId = await provisionVerifiedUser(
    CUSTOMER_EMAIL,
    "Cara Customer",
    "+8801712000222",
    "customer",
  );
  ownerCookie = await signInCookie(OWNER_EMAIL);
  customerCookie = await signInCookie(CUSTOMER_EMAIL);
});

/** Registers through the real auth API, then out-of-band promotes/verifies. */
async function provisionVerifiedUser(
  email: string,
  name: string,
  phone: string,
  role: "owner" | "customer",
): Promise<string> {
  await auth.api.signUpEmail({
    /* `as never`: the typed auth client omits the extra registration fields
     * (confirmPassword) that the server hook validates — same convention as
     * the auth-foundation suite. */
    body: {
      name,
      email,
      phone,
      password: TEST_PASSWORD,
      confirmPassword: TEST_PASSWORD,
    } as never,
  });

  /* Owner rows are provisioned out-of-band by the Owner (schema note);
   * the authorization layer re-reads this role from the DB per request. */
  await scratch.execute({
    sql: "UPDATE users SET email_verified = 1, role = ? WHERE email = ?",
    args: [role, email],
  });

  const result = await scratch.execute({
    sql: "SELECT id FROM users WHERE email = ?",
    args: [email],
  });
  return String((result.rows[0] as unknown as { id: string }).id);
}

/** Real credential sign-in; returns the raw session cookie pair. */
async function signInCookie(email: string): Promise<string> {
  /* Fresh rate-limit bucket per sign-in (limiter keys on client IP, which
   * the test runtime does not have — mirrors the auth-foundation suite). */
  await scratch.execute("DELETE FROM rate_limits");
  const response = await auth.handler(
    new Request("http://localhost:3000/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: TEST_PASSWORD }),
    }),
  );
  expect(response.status).toBe(200);
  const setCookie = response.headers.get("set-cookie");
  if (!setCookie) throw new Error("sign-in did not set a cookie");
  const pair = setCookie
    .split(/[;,]/)
    .map((part) => part.trim())
    .find((part) => part.startsWith("kaqj-robo.session_token="));
  if (!pair) throw new Error("session cookie missing from Set-Cookie");
  return pair;
}

/** Feeds the mocked request context the given session cookie (or none). */
function withSessionCookie(cookie: string | null): void {
  headersMock.mockResolvedValue(
    cookie ? new Headers({ cookie }) : new Headers(),
  );
}

const validProfile = (overrides: Record<string, unknown> = {}) => ({
  name: "Atlas Mk4",
  version: 1,
  description: "Integration fixture profile",
  config: {
    board: "ESP32-S3",
    display: "IPS 2.8in",
    audio: "MAX98357A",
    touch: true,
    imu: true,
    microphone: false,
    features: ["lidar"],
    pins: "GPIO2=SDA",
  },
  ...overrides,
});

const postProfile = (payload: unknown) =>
  postHandler(
    new Request("http://localhost:3000/api/hardware-profiles", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    }),
  );

async function storedCreatedBy(name: string): Promise<string | null> {
  const result = await scratch.execute({
    sql: "SELECT created_by FROM hardware_profiles WHERE name = ? LIMIT 1",
    args: [name],
  });
  if (result.rows.length === 0) return null;
  const row = result.rows[0] as unknown as { created_by: string | null };
  return row.created_by;
}

describe("POST /api/hardware-profiles — server-verified attribution (Fix 1)", () => {
  it("a forged createdBy pointing at another user is ignored; the owner is recorded", async () => {
    withSessionCookie(ownerCookie);

    /* The forged value is a REAL existing user id (the customer) — exactly
     * the pre-fix attack that would persist someone else's attribution. */
    const response = await postProfile(
      validProfile({ name: "Forged Attribution", createdBy: customerUserId }),
    );
    expect(response.status).toBe(201);

    const body = (await response.json()) as { item: { createdBy: string | null } };
    expect(body.item.createdBy).toBe(ownerUserId);
    expect(body.item.createdBy).not.toBe(customerUserId);
    expect(await storedCreatedBy("Forged Attribution")).toBe(ownerUserId);
  });

  it("a malformed client-supplied createdBy does not influence validation", async () => {
    withSessionCookie(ownerCookie);

    /* Pre-fix, a >64-character id failed payload validation with 400. */
    const response = await postProfile(
      validProfile({ name: "Malformed Attribution", createdBy: "x".repeat(200) }),
    );
    expect(response.status).toBe(201);
    expect(((await response.json()) as { item: { createdBy: string } }).item.createdBy).toBe(
      ownerUserId,
    );
    expect(await storedCreatedBy("Malformed Attribution")).toBe(ownerUserId);
  });

  it("omitting createdBy still records the authenticated owner", async () => {
    withSessionCookie(ownerCookie);

    const response = await postProfile(validProfile({ name: "Implicit Attribution" }));
    expect(response.status).toBe(201);
    expect(((await response.json()) as { item: { createdBy: string } }).item.createdBy).toBe(
      ownerUserId,
    );
    expect(await storedCreatedBy("Implicit Attribution")).toBe(ownerUserId);
  });

  it("unauthenticated requests keep the 401 authentication_required denial", async () => {
    withSessionCookie(null);

    const response = await postProfile(validProfile({ name: "Denied Anonymous" }));
    expect(response.status).toBe(401);
    /* Admin Phase 2: the endpoint is now permission-aware (Owner, or an admin
     * holding hardwareProfiles.create), so the 401 message no longer says
     * "as the owner" — the fail-closed contract itself is unchanged. */
    expect((await response.json()) as Record<string, string>).toEqual({
      error: "authentication_required",
      message: "Authentication required. Sign in to use this endpoint.",
    });
    expect(await storedCreatedBy("Denied Anonymous")).toBeNull();
  });

  it("non-owner sessions keep the 403 forbidden denial", async () => {
    withSessionCookie(customerCookie);

    const response = await postProfile(validProfile({ name: "Denied Customer" }));
    expect(response.status).toBe(403);
    expect((await response.json()) as Record<string, string>).toEqual({
      error: "forbidden",
      message: "You do not have permission to access this resource.",
    });
    expect(await storedCreatedBy("Denied Customer")).toBeNull();
  });
});

describe("POST /api/hardware-profiles — unique (name, version) classification (Fix 2)", () => {
  it("returns 409 profile_name_version_conflict for a duplicate (name, version)", async () => {
    withSessionCookie(ownerCookie);

    const first = await postProfile(validProfile({ name: "Conflict Probe", version: 1 }));
    expect(first.status).toBe(201);
    expect(((await first.json()) as { item: { createdBy: string } }).item.createdBy).toBe(
      ownerUserId,
    );

    const duplicate = await postProfile(validProfile({ name: "Conflict Probe", version: 1 }));
    expect(duplicate.status).toBe(409);
    const duplicateBody = (await duplicate.json()) as { error: string };
    expect(duplicateBody).toEqual({ error: "profile_name_version_conflict" });
    /* No raw database details leak to the client. */
    expect(JSON.stringify(duplicateBody)).not.toContain("constraint");
    expect(JSON.stringify(duplicateBody)).not.toContain("hardware_profiles.");
  });

  it("does not misclassify a different version as a conflict", async () => {
    withSessionCookie(ownerCookie);

    const response = await postProfile(validProfile({ name: "Conflict Probe", version: 2 }));
    expect(response.status).toBe(201);
    expect(((await response.json()) as { item: { version: number } }).item.version).toBe(2);
  });

  /* Declaration order matters: this drops the table, so it stays last. */
  it("returns 500 internal_error without leaking details for unrelated database failures", async () => {
    withSessionCookie(ownerCookie);
    await scratch.execute("DROP TABLE hardware_profiles");

    const response = await postProfile(validProfile({ name: "Broken Storage" }));
    expect(response.status).toBe(500);
    const body = (await response.json()) as { error: string };
    expect(body).toEqual({ error: "internal_error" });
    expect(JSON.stringify(body)).not.toContain("no such table");
    expect(JSON.stringify(body)).not.toContain("LIBSQL");
  });
});
