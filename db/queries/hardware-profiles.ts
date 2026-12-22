import { desc, eq } from "drizzle-orm";

import type { Database } from "../index";
import { hardwareProfiles, type HardwareProfile } from "../schema";

/**
 * Server-side data access for hardware profiles (Priority-1 integration
 * target: the Owner Console profile builder will read/write through these
 * functions once authentication exists; until then the preview UI keeps its
 * local browser storage and every API route stays guarded/denied).
 *
 * All input is validated here — route handlers never pass raw request bodies
 * to the database. Every database call is parameterized by Drizzle.
 */

/** JSON shape stored in `hardware_profiles.config` (mirrors the preview UI builder). */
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

export type CreateProfileInput = {
  name: string;
  version: number;
  description: string | null;
  config: HardwareProfileConfig;
  schemaVersion: number;
  isTemplate: boolean;
  sourceProfileId: string | null;
  createdBy: string | null;
};

export type UpdateProfileInput = {
  name?: string;
  version?: number;
  description?: string | null;
  config?: HardwareProfileConfig;
  schemaVersion?: number;
  isTemplate?: boolean;
  sourceProfileId?: string | null;
};

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

const MAX_CONFIG_JSON_LENGTH = 16_384;

type UnknownRecord = Record<string, unknown>;

function isPlainObject(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9-]{1,64}$/.test(value);
}

function validateConfig(value: unknown): ValidationResult<HardwareProfileConfig> {
  if (!isPlainObject(value)) {
    return { ok: false, error: "config must be a JSON object" };
  }

  for (const key of ["board", "display", "audio"] as const) {
    const field = value[key];
    if (typeof field !== "string" || field.trim().length === 0 || field.length > 100) {
      return { ok: false, error: `config.${key} must be a non-empty string of at most 100 characters` };
    }
  }

  for (const key of ["touch", "imu", "microphone"] as const) {
    if (typeof value[key] !== "boolean") {
      return { ok: false, error: `config.${key} must be a boolean` };
    }
  }

  const features = value.features;
  if (!Array.isArray(features) || features.length > 32) {
    return { ok: false, error: "config.features must be an array of at most 32 strings" };
  }
  for (const feature of features) {
    if (typeof feature !== "string" || feature.trim().length === 0 || feature.length > 64) {
      return { ok: false, error: "each config.features entry must be a non-empty string of at most 64 characters" };
    }
  }

  const pins = value.pins;
  if (typeof pins !== "string" || pins.length > 2000) {
    return { ok: false, error: "config.pins must be a string of at most 2000 characters" };
  }

  const config: HardwareProfileConfig = {
    board: value.board as string,
    display: value.display as string,
    audio: value.audio as string,
    touch: value.touch as boolean,
    imu: value.imu as boolean,
    microphone: value.microphone as boolean,
    features: features as string[],
    pins,
  };

  if (JSON.stringify(config).length > MAX_CONFIG_JSON_LENGTH) {
    return { ok: false, error: "config JSON exceeds the 16 KB storage limit" };
  }

  return { ok: true, value: config };
}

function validatePositiveInt(value: unknown, field: string, max: number): ValidationResult<number> {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > max) {
    return { ok: false, error: `${field} must be an integer between 1 and ${max}` };
  }
  return { ok: true, value };
}

function validateName(value: unknown): ValidationResult<string> {
  if (typeof value !== "string") {
    return { ok: false, error: "name must be a string" };
  }
  const name = value.trim();
  if (name.length < 1 || name.length > 120) {
    return { ok: false, error: "name must be 1-120 characters after trimming" };
  }
  return { ok: true, value: name };
}

function validateOptionalText(
  value: unknown,
  field: string,
  max: number,
): ValidationResult<string | null> {
  if (value === null || value === undefined) return { ok: true, value: null };
  if (typeof value !== "string" || value.length > max) {
    return { ok: false, error: `${field} must be a string of at most ${max} characters or null` };
  }
  return { ok: true, value };
}

function validateOptionalId(value: unknown, field: string): ValidationResult<string | null> {
  if (value === null || value === undefined) return { ok: true, value: null };
  if (!isValidId(value)) {
    return { ok: false, error: `${field} must be an id string of at most 64 characters (letters, digits, dashes) or null` };
  }
  return { ok: true, value };
}

/**
 * Validates a create payload; `name` and `config` are required.
 *
 * Attribution (`createdBy`) is intentionally NOT part of the request
 * contract: the stored value is assigned server-side from the authenticated
 * Owner's verified identity (see the POST route handler), so a client-supplied
 * `createdBy` can influence neither validation nor persistence — it is
 * ignored even when it happens to be well-formed.
 */
export type ParsedCreatePayload = Omit<CreateProfileInput, "createdBy">;

export function parseCreatePayload(body: unknown): ValidationResult<ParsedCreatePayload> {
  if (!isPlainObject(body)) {
    return { ok: false, error: "request body must be a JSON object" };
  }

  const name = validateName(body.name);
  if (!name.ok) return name;

  const config = validateConfig(body.config);
  if (!config.ok) return config;

  const description = validateOptionalText(body.description, "description", 500);
  if (!description.ok) return description;

  const sourceProfileId = validateOptionalId(body.sourceProfileId, "sourceProfileId");
  if (!sourceProfileId.ok) return sourceProfileId;

  let version = 1;
  if (body.version !== undefined) {
    const parsed = validatePositiveInt(body.version, "version", 1_000_000);
    if (!parsed.ok) return parsed;
    version = parsed.value;
  }

  let schemaVersion = 1;
  if (body.schemaVersion !== undefined) {
    const parsed = validatePositiveInt(body.schemaVersion, "schemaVersion", 10_000);
    if (!parsed.ok) return parsed;
    schemaVersion = parsed.value;
  }

  const isTemplate = body.isTemplate === undefined ? false : body.isTemplate;
  if (typeof isTemplate !== "boolean") {
    return { ok: false, error: "isTemplate must be a boolean" };
  }

  return {
    ok: true,
    value: {
      name: name.value,
      version,
      description: description.value,
      config: config.value,
      schemaVersion,
      isTemplate,
      sourceProfileId: sourceProfileId.value,
    },
  };
}

/** Validates an update payload; every field is optional but at least one must be present. */
export function parseUpdatePayload(body: unknown): ValidationResult<UpdateProfileInput> {
  if (!isPlainObject(body)) {
    return { ok: false, error: "request body must be a JSON object" };
  }

  const update: UpdateProfileInput = {};
  let hasField = false;

  if (body.name !== undefined) {
    const parsed = validateName(body.name);
    if (!parsed.ok) return parsed;
    update.name = parsed.value;
    hasField = true;
  }

  if (body.version !== undefined) {
    const parsed = validatePositiveInt(body.version, "version", 1_000_000);
    if (!parsed.ok) return parsed;
    update.version = parsed.value;
    hasField = true;
  }

  if (body.description !== undefined) {
    const parsed = validateOptionalText(body.description, "description", 500);
    if (!description.ok) return description;
    update.description = parsed.value;
    hasField = true;
  }

  if (body.config !== undefined) {
    const parsed = validateConfig(body.config);
    if (!parsed.ok) return parsed;
    update.config = parsed.value;
    hasField = true;
  }

  if (body.schemaVersion !== undefined) {
    const parsed = validatePositiveInt(body.schemaVersion, "schemaVersion", 10_000);
    if (!parsed.ok) return parsed;
    update.schemaVersion = parsed.value;
    hasField = true;
  }

  if (body.isTemplate !== undefined) {
    if (typeof body.isTemplate !== "boolean") {
      return { ok: false, error: "isTemplate must be a boolean" };
    }
    update.isTemplate = body.isTemplate;
    hasField = true;
  }

  if (body.sourceProfileId !== undefined) {
    const parsed = validateOptionalId(body.sourceProfileId, "sourceProfileId");
    if (!parsed.ok) return parsed;
    update.sourceProfileId = parsed.value;
    hasField = true;
  }

  if (!hasField) {
    return { ok: false, error: "at least one updatable field is required" };
  }

  return { ok: true, value: update };
}

/** Re-validates the stored JSON on read so corrupt rows fail loudly, not silently. */
function toRecord(row: HardwareProfile): HardwareProfileRecord {
  const config = validateConfig(JSON.parse(row.config) as unknown);
  if (!config.ok) {
    throw new Error(`hardware_profiles row ${row.id} contains an invalid config payload`);
  }

  return {
    id: row.id,
    name: row.name,
    version: row.version,
    description: row.description,
    config: config.value,
    schemaVersion: row.schemaVersion,
    isTemplate: row.isTemplate,
    sourceProfileId: row.sourceProfileId,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * SQLite unique-violation signatures. `UNIQUE constraint failed` is the
 * message text SQLite itself emits; `SQLITE_CONSTRAINT_UNIQUE` is the
 * unambiguous extended result code that some driver layers surface as a
 * `code` property instead. The bare `SQLITE_CONSTRAINT` code is deliberately
 * NOT matched here: it also covers CHECK / NOT NULL / FOREIGN KEY failures,
 * which must keep surfacing as internal errors, not name-version conflicts.
 */
const UNIQUE_MESSAGE_PATTERN = /UNIQUE constraint failed/i;
const UNIQUE_EXTENDED_CODE = "SQLITE_CONSTRAINT_UNIQUE";

/**
 * Upper bound for `cause`-chain traversal. The real stack nests at most a
 * few levels (DrizzleQueryError → LibsqlError → SqliteError), so 10 is a
 * generous safety bound against adversarially long chains.
 */
const MAX_UNIQUE_ERROR_DEPTH = 10;

/**
 * Detects SQLite unique-constraint failures even when the driver wraps the
 * original error. Drizzle (>= 0.38) throws a `DrizzleQueryError` whose own
 * message is just "Failed query: …", keeping the original SQLite error in
 * `cause`; the libSQL client may add another layer (`LibsqlError` →
 * `SqliteError`). Detection therefore walks the `cause` chain:
 *
 * - depth-limited (`MAX_UNIQUE_ERROR_DEPTH`) so long chains stay bounded;
 * - cycle-safe via object identity, so a `cause` loop cannot recurse
 *   forever;
 * - conservative: only genuine unique-constraint signatures match, so every
 *   other database error returns false and surfaces as HTTP 500 upstream.
 */
export function isUniqueConstraintError(error: unknown): boolean {
  const visited = new Set<unknown>();
  let current: unknown = error;

  for (let depth = 0; depth < MAX_UNIQUE_ERROR_DEPTH; depth += 1) {
    if (!(current instanceof Error)) return false;
    if (visited.has(current)) return false; /* `cause` cycle: stop safely. */
    visited.add(current);

    if (UNIQUE_MESSAGE_PATTERN.test(current.message)) return true;

    const code = (current as { code?: unknown }).code;
    if (typeof code === "string" && code.toUpperCase() === UNIQUE_EXTENDED_CODE) {
      return true;
    }

    current = (current as { cause?: unknown }).cause;
  }

  return false;
}

export async function listHardwareProfiles(
  db: Database,
): Promise<HardwareProfileRecord[]> {
  const rows = await db
    .select()
    .from(hardwareProfiles)
    .orderBy(desc(hardwareProfiles.updatedAt), desc(hardwareProfiles.createdAt));
  return rows.map(toRecord);
}

export async function getHardwareProfile(
  db: Database,
  id: string,
): Promise<HardwareProfileRecord | null> {
  const rows = await db
    .select()
    .from(hardwareProfiles)
    .where(eq(hardwareProfiles.id, id))
    .limit(1);
  return rows.length > 0 ? toRecord(rows[0]) : null;
}

export async function createHardwareProfile(
  db: Database,
  input: CreateProfileInput,
): Promise<HardwareProfileRecord> {
  const rows = await db
    .insert(hardwareProfiles)
    .values({
      name: input.name,
      version: input.version,
      description: input.description,
      config: JSON.stringify(input.config),
      schemaVersion: input.schemaVersion,
      isTemplate: input.isTemplate,
      sourceProfileId: input.sourceProfileId,
      createdBy: input.createdBy,
      updatedAt: new Date(),
    })
    .returning();
  return toRecord(rows[0]);
}

export async function updateHardwareProfile(
  db: Database,
  id: string,
  input: UpdateProfileInput,
): Promise<HardwareProfileRecord | null> {
  const patch: Partial<typeof hardwareProfiles.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (input.name !== undefined) patch.name = input.name;
  if (input.version !== undefined) patch.version = input.version;
  if (input.description !== undefined) patch.description = input.description;
  if (input.config !== undefined) patch.config = JSON.stringify(input.config);
  if (input.schemaVersion !== undefined) patch.schemaVersion = input.schemaVersion;
  if (input.isTemplate !== undefined) patch.isTemplate = input.isTemplate;
  if (input.sourceProfileId !== undefined) patch.sourceProfileId = input.sourceProfileId;

  const rows = await db
    .update(hardwareProfiles)
    .set(patch)
    .where(eq(hardwareProfiles.id, id))
    .returning();
  return rows.length > 0 ? toRecord(rows[0]) : null;
}

export async function deleteHardwareProfile(
  db: Database,
  id: string,
): Promise<boolean> {
  const rows = await db
    .delete(hardwareProfiles)
    .where(eq(hardwareProfiles.id, id))
    .returning();
  return rows.length > 0;
}

/** Copies a profile ("Duplicate" in the Owner Console), recording copy lineage. */
export async function duplicateHardwareProfile(
  db: Database,
  id: string,
  overrides: { name?: string } = {},
): Promise<HardwareProfileRecord | null> {
  const rows = await db
    .select()
    .from(hardwareProfiles)
    .where(eq(hardwareProfiles.id, id))
    .limit(1);
  const source = rows[0];
  if (!source) return null;

  const inserted = await db
    .insert(hardwareProfiles)
    .values({
      name: overrides.name ?? `${source.name} Copy`,
      version: 1,
      description: source.description,
      config: source.config,
      schemaVersion: source.schemaVersion,
      isTemplate: source.isTemplate,
      sourceProfileId: source.id,
      createdBy: source.createdBy,
      updatedAt: new Date(),
    })
    .returning();
  return toRecord(inserted[0]);
}
