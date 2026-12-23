import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Admin Phase 1 unit suite — pins the client-side security invariants and
 * transport behavior of lib/api/admin-profiles.ts against a mocked `fetch`.
 *
 * The load-bearing assertions here:
 * - the shipped client NEVER transmits `createdBy` (identity metadata is
 *   never client-supplied, even for wrongly-typed callers);
 * - the form path never transmits `schemaVersion` (server-controlled);
 * - updates never transmit `version` (server preserves it, so an edit can
 *   never overwrite a different (name, version) row);
 * - every non-success path maps to a typed ProfileApiError code, and
 *   malformed/non-JSON server responses fail loudly instead of rendering.
 */

import {
  HARDWARE_PROFILES_API,
  ProfileApiError,
  createProfile,
  deleteProfile,
  duplicatePayload,
  duplicateProfile,
  getProfile,
  hasNameVersionConflict,
  listProfiles,
  parseProfileConfig,
  parseProfileRecord,
  toCreatePayload,
  toFormValues,
  toUpdatePayload,
  updateProfile,
  type HardwareProfileRecord,
} from "@/lib/api/admin-profiles";

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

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

const recordFixture: HardwareProfileRecord = {
  id: "a1b2c3d4",
  name: "QUBI Basic",
  version: 1,
  description: null,
  config: validConfig,
  schemaVersion: 1,
  isTemplate: false,
  sourceProfileId: null,
  createdBy: null,
  createdAt: "2026-12-22T00:00:00.000Z",
  updatedAt: "2026-12-22T00:00:00.000Z",
};

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function lastCall(): { url: string; init: RequestInit } {
  const call = fetchMock.mock.calls[fetchMock.mock.calls.length - 1] as
    | [string, RequestInit]
    | undefined;
  if (!call) throw new Error("fetch was not called");
  return { url: call[0], init: call[1] ?? {} };
}

async function caught(promise: Promise<unknown>): Promise<ProfileApiError> {
  try {
    await promise;
  } catch (error) {
    return error as ProfileApiError;
  }
  throw new Error("expected the promise to reject");
}

describe("admin-profiles client — transport", () => {
  it("listProfiles performs a same-origin GET on the collection endpoint and parses items", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { items: [recordFixture] }));

    const items = await listProfiles();

    expect(items).toHaveLength(1);
    expect(items[0]).toEqual(recordFixture);
    expect(lastCall().url).toBe(HARDWARE_PROFILES_API);
    expect(lastCall().init.method).toBe("GET");
    expect(lastCall().init.credentials).toBe("same-origin");
  });

  it("createProfile posts a whitelisted payload — createdBy can never reach the wire", async () => {
    const payload = {
      ...toCreatePayload({ name: "X", version: 1, config: validConfig, isTemplate: false }),
      createdBy: "attacker-user-id",
    } as unknown as Parameters<typeof createProfile>[0];
    fetchMock.mockResolvedValueOnce(jsonResponse(201, { item: { ...recordFixture, name: "X" } }));

    const created = await createProfile(payload);

    expect(created.name).toBe("X");
    expect(lastCall().init.method).toBe("POST");
    expect(lastCall().url).toBe(HARDWARE_PROFILES_API);
    expect(JSON.parse(String(lastCall().init.body))).toEqual({
      name: "X",
      version: 1,
      config: validConfig,
      isTemplate: false,
    });
    const body = JSON.parse(String(lastCall().init.body)) as Record<string, unknown>;
    expect(body.createdBy).toBeUndefined();
    expect(body.schemaVersion).toBeUndefined();
  });

  it("updateProfile patches by id and never transmits version/schemaVersion", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, { item: { ...recordFixture, name: "Renamed" } }),
    );

    const result = await updateProfile(
      "a1b2c3d4",
      toUpdatePayload({ name: "Renamed", version: 7, config: validConfig, isTemplate: true }),
    );

    expect(result.name).toBe("Renamed");
    expect(lastCall().url).toBe(`${HARDWARE_PROFILES_API}/a1b2c3d4`);
    expect(lastCall().init.method).toBe("PATCH");
    const body = JSON.parse(String(lastCall().init.body)) as Record<string, unknown>;
    expect(body).toEqual({ name: "Renamed", config: validConfig, isTemplate: true });
    expect(body.version).toBeUndefined();
    expect(body.schemaVersion).toBeUndefined();
    expect(body.createdBy).toBeUndefined();
  });

  it("deleteProfile hits DELETE /:id and resolves true", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { deleted: true }));

    await expect(deleteProfile("a1b2c3d4")).resolves.toBe(true);

    expect(lastCall().url).toBe(`${HARDWARE_PROFILES_API}/a1b2c3d4`);
    expect(lastCall().init.method).toBe("DELETE");
  });

  it("getProfile resolves null on profile_not_found", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(404, { error: "profile_not_found" }));

    await expect(getProfile("missing-id")).resolves.toBeNull();
  });

  it("duplicateProfile posts the duplicate to the collection endpoint with copy lineage", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(201, { item: { ...recordFixture, name: "QUBI Basic Copy", sourceProfileId: "a1b2c3d4" } }),
    );

    const created = await duplicateProfile(recordFixture);

    expect(created.name).toBe("QUBI Basic Copy");
    expect(created.sourceProfileId).toBe("a1b2c3d4");
    const body = JSON.parse(String(lastCall().init.body)) as Record<string, unknown>;
    expect(body.name).toBe("QUBI Basic Copy");
    expect(body.version).toBe(1);
    expect(body.sourceProfileId).toBe("a1b2c3d4");
    expect(body.createdBy).toBeUndefined();
  });
});

describe("admin-profiles client — error mapping", () => {
  it.each([
    [401, { error: "authentication_required" }, "authentication_required"],
    [403, { error: "forbidden" }, "forbidden"],
    [403, { error: "account_suspended" }, "account_suspended"],
    [400, { error: "invalid_json" }, "invalid_json"],
    [400, { error: "validation_failed", message: "config.touch must be a boolean" }, "validation_failed"],
    [404, { error: "profile_not_found" }, "profile_not_found"],
    [409, { error: "profile_name_version_conflict" }, "profile_name_version_conflict"],
    [500, { error: "internal_error" }, "internal_error"],
    [503, { error: "totally_unknown_code" }, "http_error"],
  ])("maps HTTP %i %p to %s", async (status, body, expectedCode) => {
    fetchMock.mockResolvedValueOnce(jsonResponse(status, body));

    const error = await caught(listProfiles());

    expect(error).toBeInstanceOf(ProfileApiError);
    expect(error.code).toBe(expectedCode);
  });

  it("carries the server validation detail without treating it as trusted", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(400, { error: "validation_failed", message: "config.pins must be a string of at most 2000 characters" }),
    );

    const error = await caught(createProfile(toCreatePayload({ name: "X", version: 1, config: validConfig, isTemplate: false })));

    expect(error.code).toBe("validation_failed");
    expect(error.detail).toBe("config.pins must be a string of at most 2000 characters");
  });

  it("network failures surface as network_error with no internals", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    const error = await caught(listProfiles());

    expect(error.code).toBe("network_error");
    expect(error.status).toBeNull();
  });

  it("non-JSON server responses fail loudly as invalid_response", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("<html>gateway error</html>", { status: 502, headers: { "Content-Type": "text/html" } }),
    );

    const error = await caught(listProfiles());

    expect(error.code).toBe("invalid_response");
  });

  it("a 200 response with a non-object body is invalid_response", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, [recordFixture]));

    const error = await caught(listProfiles());

    expect(error.code).toBe("invalid_response");
  });
});

describe("admin-profiles client — payload builders and parsers", () => {
  it("toCreatePayload never sets schemaVersion; version/sourceProfileId options drive new versions", () => {
    const values = { name: "QUBI", version: 3, config: validConfig, isTemplate: false };

    const plain = toCreatePayload(values);
    expect(plain).toEqual({ name: "QUBI", version: 3, config: validConfig, isTemplate: false });
    expect("schemaVersion" in plain).toBe(false);
    expect("createdBy" in plain).toBe(false);

    const nextVersion = toCreatePayload(values, { version: 4, sourceProfileId: "src-1" });
    expect(nextVersion.version).toBe(4);
    expect(nextVersion.sourceProfileId).toBe("src-1");
    expect("schemaVersion" in nextVersion).toBe(false);
  });

  it("toUpdatePayload only carries editable fields", () => {
    const patch = toUpdatePayload({ name: "QUBI", version: 2, config: validConfig, isTemplate: true });

    expect(patch).toEqual({ name: "QUBI", config: validConfig, isTemplate: true });
    expect("version" in patch).toBe(false);
    expect("schemaVersion" in patch).toBe(false);
    expect("createdBy" in patch).toBe(false);
  });

  it("duplicatePayload mirrors the server duplicate semantics without identity metadata", () => {
    const source: HardwareProfileRecord = {
      ...recordFixture,
      name: "QUBI",
      version: 4,
      description: "base build",
      isTemplate: true,
      createdBy: "owner-1",
    };

    const payload = duplicatePayload(source);

    expect(payload).toEqual({
      name: "QUBI Copy",
      version: 1,
      description: "base build",
      config: validConfig,
      schemaVersion: 1,
      isTemplate: true,
      sourceProfileId: "a1b2c3d4",
    });
    expect("createdBy" in payload).toBe(false);
    expect(payload.config.features).not.toBe(source.config.features);
  });

  it("toFormValues copies a record into builder values without sharing arrays", () => {
    const form = toFormValues(recordFixture);

    expect(form).toEqual({
      name: "QUBI Basic",
      version: 1,
      config: validConfig,
      isTemplate: false,
    });
    expect(form.config.features).not.toBe(recordFixture.config.features);
  });

  it("hasNameVersionConflict flags exact (name, version) pairs only", () => {
    const stored: HardwareProfileRecord[] = [
      recordFixture,
      { ...recordFixture, id: "row-2", name: "QUBI Basic", version: 2 },
      { ...recordFixture, id: "row-3", name: "qubi basic", version: 1 },
    ];

    expect(hasNameVersionConflict(stored, "QUBI Basic", 1)).toBe(true);
    /* Same name at a free version is not a conflict (versioned rows coexist). */
    expect(hasNameVersionConflict(stored, "QUBI Basic", 3)).toBe(false);
    /* Names are compared as stored (already trimmed server-side). */
    expect(hasNameVersionConflict(stored, "  QUBI Basic  ", 1)).toBe(true);
    expect(hasNameVersionConflict(stored, "QUBI PRO", 1)).toBe(false);
    /* An in-place edit never conflicts with itself. */
    expect(hasNameVersionConflict(stored, "QUBI Basic", 1, "a1b2c3d4")).toBe(false);
    expect(hasNameVersionConflict(stored, "QUBI Basic", 1, "row-3")).toBe(true);
    expect(hasNameVersionConflict([], "Anything", 1)).toBe(false);
  });

  it("parseProfileRecord rejects corrupted records", () => {
    const broken: Array<Record<string, unknown>> = [
      { ...recordFixture, id: 42 } as unknown as Record<string, unknown>,
      { ...recordFixture, version: 0 } as unknown as Record<string, unknown>,
      { ...recordFixture, config: "nope" } as unknown as Record<string, unknown>,
      { ...recordFixture, schemaVersion: "1" } as unknown as Record<string, unknown>,
      { ...recordFixture, isTemplate: "false" } as unknown as Record<string, unknown>,
      { ...recordFixture, createdAt: 123 } as unknown as Record<string, unknown>,
      { name: "incomplete" },
    ];
    for (const entry of broken) {
      expect(() => parseProfileRecord(entry)).toThrow(ProfileApiError);
    }
  });

  it("parseProfileConfig enforces the server-side limits", () => {
    expect(parseProfileConfig(validConfig)).toEqual(validConfig);
    expect(() => parseProfileConfig({ ...validConfig, board: "" })).toThrow(ProfileApiError);
    expect(() => parseProfileConfig({ ...validConfig, display: "x".repeat(101) })).toThrow(ProfileApiError);
    expect(() => parseProfileConfig({ ...validConfig, touch: "yes" })).toThrow(ProfileApiError);
    expect(() => parseProfileConfig({ ...validConfig, features: Array.from({ length: 33 }, (_, i) => `F${i}`) })).toThrow(ProfileApiError);
    expect(() => parseProfileConfig({ ...validConfig, features: [""] })).toThrow(ProfileApiError);
    expect(() => parseProfileConfig({ ...validConfig, pins: "x".repeat(2001) })).toThrow(ProfileApiError);
    expect(parseProfileConfig({ ...validConfig, pins: "" })).toEqual({ ...validConfig, pins: "" });
  });
});
