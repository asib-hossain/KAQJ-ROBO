/**
 * lib/api/admin-profiles.ts — client-side transport for the Owner Console
 * hardware profile builder (Admin Phase 1).
 *
 * Every contract below mirrors the real server implementation — read from
 * db/queries/hardware-profiles.ts (parse/validate logic) and
 * app/api/hardware-profiles/route.ts + app/api/hardware-profiles/[id]/route.ts.
 * No field names or response shapes are invented here.
 *
 * Endpoint contract (all bodies JSON):
 * - GET    /api/hardware-profiles        → 200 { items: HardwareProfileRecord[] }
 * - POST   /api/hardware-profiles        → 201 { item } | 400 invalid_json / validation_failed
 *                                          | 409 profile_name_version_conflict | 500
 * - GET    /api/hardware-profiles/[id]   → 200 { item } | 404 profile_not_found
 * - PATCH  /api/hardware-profiles/[id]   → 200 { item } | 400 | 404 | 409 | 500
 * - DELETE /api/hardware-profiles/[id]   → 200 { deleted: true } | 404 | 500
 * Owner guard (fail-closed, on every handler, before any DB access):
 * 401 authentication_required | 403 forbidden | 403 account_suspended.
 *
 * Security invariants enforced by THIS client (Phase 1 requirement E):
 * - `createdBy` is NEVER sent. The shipped UI cannot spoof identity
 *   metadata; rows created through this client store createdBy = null.
 *   (Server-side session-based assignment needs a route-handler change
 *   outside the approved Phase 1 file scope — reported to the Owner.)
 * - The form path NEVER sends `schemaVersion`: the server validates the
 *   field (integer 1..10000) and defaults to 1, so the config shape version
 *   stays server-controlled and this client cannot bypass that validation.
 *   Only duplicatePayload copies the source row's already-stored value.
 * - Updates NEVER send `version` (or schemaVersion): the server preserves
 *   stored values, so an edit can never overwrite a different
 *   (name, version) row or bump the schema version.
 * - Every request is independently authorized server-side by requireOwner();
 *   this helper deliberately contains no client-side authorization logic.
 *
 * Known API limitation (documented, not worked around): the backend has no
 * dedicated duplicate endpoint. Duplication reuses POST create with
 * `sourceProfileId` lineage, mirroring duplicateHardwareProfile() semantics
 * ("name Copy", version 1, copied config/description/schemaVersion/isTemplate).
 */

export const HARDWARE_PROFILES_API = "/api/hardware-profiles";

/** JSON shape stored in `hardware_profiles.config` (server-validated). */
export type HardwareProfileConfig = {
  board: string;
  display: string;
  audio: string;
  touch: boolean;
  imu: boolean;
  microphone: boolean;
  features: string[];
  pins: string;
};

/** One row as returned by the API (mirrors HardwareProfileRecord server type). */
export type HardwareProfileRecord = {
  id: string;
  name: string;
  version: number;
  description: string | null;
  config: HardwareProfileConfig;
  schemaVersion: number;
  isTemplate: boolean;
  sourceProfileId: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
};

/**
 * Payload accepted by POST /api/hardware-profiles, as this client may send
 * it. `createdBy` is intentionally absent — identity metadata is never
 * client-supplied. `schemaVersion` is optional ONLY for duplicates that copy
 * the source row's stored value; the form path omits it (server default 1).
 */
export type CreateProfilePayload = {
  name: string;
  version: number;
  description?: string | null;
  config: HardwareProfileConfig;
  schemaVersion?: number;
  isTemplate: boolean;
  sourceProfileId?: string | null;
};

/**
 * Payload accepted by PATCH /api/hardware-profiles/[id], restricted to the
 * fields the builder edits. `version`, `schemaVersion` and `createdBy` are
 * deliberately absent so an edit can never change version, schema or
 * identity data server-side.
 */
export type UpdateProfilePayload = {
  name?: string;
  description?: string | null;
  config?: HardwareProfileConfig;
  isTemplate?: boolean;
  sourceProfileId?: string | null;
};

/** Builder form values held in component state (never sent as-is). */
export type ProfileFormValues = {
  name: string;
  version: number;
  config: HardwareProfileConfig;
  isTemplate: boolean;
};

export type ProfileErrorCode =
  | "network_error"
  | "invalid_response"
  | "http_error"
  | "authentication_required"
  | "forbidden"
  | "account_suspended"
  | "invalid_json"
  | "validation_failed"
  | "profile_name_version_conflict"
  | "profile_not_found"
  | "internal_error";

/** Typed failure for every non-success path of this module. */
export class ProfileApiError extends Error {
  readonly code: ProfileErrorCode;
  readonly status: number | null;
  /** Server-provided validation detail, when present (never secrets). */
  readonly detail: string | null;

  constructor(
    code: ProfileErrorCode,
    message: string,
    options: { status?: number | null; detail?: string | null } = {},
  ) {
    super(message);
    this.name = "ProfileApiError";
    this.code = code;
    this.status = options.status ?? null;
    this.detail = options.detail ?? null;
  }
}

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const KNOWN_ERROR_CODES = new Set<ProfileErrorCode>([
  "authentication_required",
  "forbidden",
  "account_suspended",
  "invalid_json",
  "validation_failed",
  "profile_name_version_conflict",
  "profile_not_found",
  "internal_error",
]);

function errorFromStatus(status: number, body: unknown): ProfileApiError {
  const record = isRecord(body) ? body : {};
  const rawCode = typeof record.error === "string" ? record.error : "";
  const detail = typeof record.message === "string" ? record.message : null;
  const fallback: ProfileErrorCode =
    status === 401
      ? "authentication_required"
      : status === 403
        ? "forbidden"
        : status === 400
          ? "validation_failed"
          : status === 404
            ? "profile_not_found"
            : status === 409
              ? "profile_name_version_conflict"
              : status === 500
                ? "internal_error"
                : "http_error";
  const code = KNOWN_ERROR_CODES.has(rawCode as ProfileErrorCode)
    ? (rawCode as ProfileErrorCode)
    : fallback;
  const message =
    code === "profile_name_version_conflict"
      ? "A profile with this name and version already exists."
      : code === "profile_not_found"
        ? "That profile no longer exists."
        : code === "validation_failed"
          ? "The server rejected the profile data."
          : code === "authentication_required"
            ? "Owner authentication is required."
            : code === "account_suspended"
              ? "This account is suspended."
              : code === "forbidden"
                ? "Owner permission is required."
                : `Request failed (HTTP ${status}).`;
  return new ProfileApiError(code, message, { status, detail });
}

async function requestJson(path: string, init: RequestInit): Promise<UnknownRecord> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
    });
  } catch {
    throw new ProfileApiError(
      "network_error",
      "The request never reached the server.",
    );
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ProfileApiError(
      "invalid_response",
      `The server returned a non-JSON response (HTTP ${response.status}).`,
      { status: response.status },
    );
  }

  if (!response.ok) {
    throw errorFromStatus(response.status, body);
  }
  if (!isRecord(body)) {
    throw new ProfileApiError(
      "invalid_response",
      "The server response was not a JSON object.",
      { status: response.status },
    );
  }
  return body;
}

function invalidResponse(): ProfileApiError {
  return new ProfileApiError(
    "invalid_response",
    "The server response did not match the hardware profile contract.",
  );
}

/** Defensive parse of a server record so malformed responses fail loudly. */
export function parseProfileRecord(value: unknown): HardwareProfileRecord {
  if (!isRecord(value)) throw invalidResponse();

  const text = (field: unknown): string => {
    if (typeof field !== "string") throw invalidResponse();
    return field;
  };
  const optionalText = (field: unknown): string | null => {
    if (field !== null && typeof field !== "string") throw invalidResponse();
    return field;
  };
  const positiveInt = (field: unknown): number => {
    if (typeof field !== "number" || !Number.isInteger(field) || field < 1) {
      throw invalidResponse();
    }
    return field;
  };

  return {
    id: text(value.id),
    name: text(value.name),
    version: positiveInt(value.version),
    description: optionalText(value.description),
    config: parseProfileConfig(value.config),
    schemaVersion: positiveInt(value.schemaVersion),
    isTemplate: typeof value.isTemplate === "boolean" ? value.isTemplate : throwInvalid(),
    sourceProfileId: optionalText(value.sourceProfileId),
    createdBy: optionalText(value.createdBy),
    createdAt: text(value.createdAt),
    updatedAt: text(value.updatedAt),
  };
}

function throwInvalid(): never {
  throw invalidResponse();
}

/** Mirrors the server's validateConfig() limits; corrupt responses throw. */
export function parseProfileConfig(value: unknown): HardwareProfileConfig {
  if (!isRecord(value)) throw invalidResponse();
  for (const field of ["board", "display", "audio"] as const) {
    const entry = value[field];
    if (typeof entry !== "string" || entry.length === 0 || entry.length > 100) {
      throw invalidResponse();
    }
  }
  for (const field of ["touch", "imu", "microphone"] as const) {
    if (typeof value[field] !== "boolean") throw invalidResponse();
  }
  const features = value.features;
  if (!Array.isArray(features) || features.length > 32) throw invalidResponse();
  for (const feature of features) {
    if (typeof feature !== "string" || feature.length === 0 || feature.length > 64) {
      throw invalidResponse();
    }
  }
  const pins = value.pins;
  if (typeof pins !== "string" || pins.length > 2000) throw invalidResponse();

  return {
    board: value.board as string,
    display: value.display as string,
    audio: value.audio as string,
    touch: value.touch as boolean,
    imu: value.imu as boolean,
    microphone: value.microphone as boolean,
    features: features as string[],
    pins,
  };
}

function itemFrom(body: UnknownRecord): HardwareProfileRecord {
  if (!("item" in body)) throw invalidResponse();
  return parseProfileRecord(body.item);
}

/**
 * Whitelist builder for POST bodies. `createdBy` cannot reach the wire even
 * if a wrongly-typed caller injects it.
 */
function createBody(input: CreateProfilePayload): UnknownRecord {
  const body: UnknownRecord = {
    name: input.name,
    version: input.version,
    config: input.config,
    isTemplate: input.isTemplate,
  };
  if (input.description !== undefined) body.description = input.description;
  if (input.schemaVersion !== undefined) body.schemaVersion = input.schemaVersion;
  if (input.sourceProfileId !== undefined) body.sourceProfileId = input.sourceProfileId;
  return body;
}

/** Whitelist builder for PATCH bodies — never version/schemaVersion/createdBy. */
function updateBody(patch: UpdateProfilePayload): UnknownRecord {
  const body: UnknownRecord = {};
  if (patch.name !== undefined) body.name = patch.name;
  if (patch.description !== undefined) body.description = patch.description;
  if (patch.config !== undefined) body.config = patch.config;
  if (patch.isTemplate !== undefined) body.isTemplate = patch.isTemplate;
  if (patch.sourceProfileId !== undefined) body.sourceProfileId = patch.sourceProfileId;
  return body;
}

/** GET /api/hardware-profiles — every saved profile (newest update first). */
export async function listProfiles(): Promise<HardwareProfileRecord[]> {
  const body = await requestJson(HARDWARE_PROFILES_API, { method: "GET" });
  if (!Array.isArray(body.items)) throw invalidResponse();
  return body.items.map((entry) => parseProfileRecord(entry));
}

/** GET /api/hardware-profiles/[id] — null when the profile does not exist. */
export async function getProfile(id: string): Promise<HardwareProfileRecord | null> {
  try {
    const body = await requestJson(
      `${HARDWARE_PROFILES_API}/${encodeURIComponent(id)}`,
      { method: "GET" },
    );
    return itemFrom(body);
  } catch (error) {
    if (error instanceof ProfileApiError && error.code === "profile_not_found") {
      return null;
    }
    throw error;
  }
}

/** POST /api/hardware-profiles — create; returns the stored row. */
export async function createProfile(
  input: CreateProfilePayload,
): Promise<HardwareProfileRecord> {
  const body = await requestJson(HARDWARE_PROFILES_API, {
    method: "POST",
    body: JSON.stringify(createBody(input)),
  });
  return itemFrom(body);
}

/** PATCH /api/hardware-profiles/[id] — partial update; returns the stored row. */
export async function updateProfile(
  id: string,
  patch: UpdateProfilePayload,
): Promise<HardwareProfileRecord> {
  const body = await requestJson(
    `${HARDWARE_PROFILES_API}/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify(updateBody(patch)) },
  );
  return itemFrom(body);
}

/** DELETE /api/hardware-profiles/[id] — true when a row was removed. */
export async function deleteProfile(id: string): Promise<boolean> {
  const body = await requestJson(
    `${HARDWARE_PROFILES_API}/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
  if (body.deleted !== true) throw invalidResponse();
  return true;
}

/** Payload that duplicates a profile through the supported create endpoint. */
export function duplicatePayload(
  source: HardwareProfileRecord,
  overrides: { name?: string } = {},
): CreateProfilePayload {
  return {
    name: overrides.name ?? `${source.name} Copy`,
    version: 1,
    description: source.description,
    config: { ...source.config, features: [...source.config.features] },
    /* Copies the source row's already-stored, server-validated shape version. */
    schemaVersion: source.schemaVersion,
    isTemplate: source.isTemplate,
    sourceProfileId: source.id,
  };
}

/** Convenience wrapper: duplicate via POST create (no dedicated endpoint). */
export async function duplicateProfile(
  source: HardwareProfileRecord,
  overrides: { name?: string } = {},
): Promise<HardwareProfileRecord> {
  return createProfile(duplicatePayload(source, overrides));
}

/**
 * Client-side (name, version) conflict pre-check for the single-Owner
 * console. The authoritative enforcement is the database unique index, but
 * the current server returns a generic 500 for constraint violations
 * (isUniqueConstraintError misses the drizzle-wrapped cause — reported to
 * the Owner), so the builder checks the freshly-loaded list first to give a
 * clear conflict message instead of a generic server error. `excludeId`
 * keeps an in-place edit from conflicting with itself.
 */
export function hasNameVersionConflict(
  profiles: HardwareProfileRecord[],
  name: string,
  version: number,
  excludeId?: string | null,
): boolean {
  const trimmed = name.trim();
  return profiles.some(
    (profile) =>
      profile.id !== excludeId && profile.name === trimmed && profile.version === version,
  );
}

/** Loads builder state from a stored row. */
export function toFormValues(record: HardwareProfileRecord): ProfileFormValues {
  return {
    name: record.name,
    version: record.version,
    config: { ...record.config, features: [...record.config.features] },
    isTemplate: record.isTemplate,
  };
}

/**
 * Create payload from builder values. Never sets `schemaVersion` (server
 * default 1) and never carries identity metadata.
 */
export function toCreatePayload(
  values: ProfileFormValues,
  options: { version?: number; sourceProfileId?: string | null } = {},
): CreateProfilePayload {
  return {
    name: values.name,
    version: options.version ?? values.version,
    config: { ...values.config, features: [...values.config.features] },
    isTemplate: values.isTemplate,
    ...(options.sourceProfileId ? { sourceProfileId: options.sourceProfileId } : {}),
  };
}

/**
 * Update payload from builder values: only editable fields. `version`,
 * `schemaVersion` and `createdBy` are deliberately absent — the server
 * preserves them, so edits cannot overwrite another version row or alter
 * schema/identity metadata.
 */
export function toUpdatePayload(values: ProfileFormValues): UpdateProfilePayload {
  return {
    name: values.name,
    config: { ...values.config, features: [...values.config.features] },
    isTemplate: values.isTemplate,
  };
}
