/**
 * lib/admin/permissions.ts — the Admin Panel permission catalog (Admin
 * Phase 2). Pure module: no server-only imports, so both the server
 * authorization layer and the client-side permission editor consume the
 * exact same definitions.
 *
 * Permissions are flat "<module>.<action>" keys stored as a JSON array in
 * admin_permissions.permissions. The Owner assigns them per admin; a newly
 * promoted admin starts with an EMPTY set (fail-closed default). The Owner
 * role never consults this catalog — full access is a property of the role.
 *
 * Server-side note: the catalog is also the whitelist for every write path.
 * Unknown keys are rejected on write and filtered out on read (defensive
 * against manually corrupted rows), so a permission value can never grant
 * anything outside this table.
 */

export const PANEL_MODULES = [
  "dashboard",
  "userManagement",
  "robotModels",
  "hardwareProfiles",
  "osBuilder",
  "brandManagement",
  "firmwareReleases",
  "auditLogs",
  "platformSettings",
] as const;

export type PanelModule = (typeof PANEL_MODULES)[number];

export type PanelPermissionAction =
  | "view"
  | "create"
  | "edit"
  | "delete"
  | "manage"
  | "build"
  | "publish";

export type PanelPermissionDefinition = {
  /** Full key, e.g. "hardwareProfiles.edit". */
  key: string;
  module: PanelModule;
  action: PanelPermissionAction;
};

/**
 * The exact permission surface of the platform. Existing modules
 * (dashboard, hardware profiles, audit logs) are enforced server-side today;
 * the remaining entries are reserved for the modules that ship later —
 * defining them now keeps the catalog stable so grants survive future
 * releases without re-migration.
 */
export const PANEL_PERMISSION_CATALOG: readonly PanelPermissionDefinition[] = [
  { key: "dashboard.view", module: "dashboard", action: "view" },
  { key: "userManagement.view", module: "userManagement", action: "view" },
  { key: "userManagement.manage", module: "userManagement", action: "manage" },
  { key: "robotModels.view", module: "robotModels", action: "view" },
  { key: "robotModels.manage", module: "robotModels", action: "manage" },
  { key: "hardwareProfiles.view", module: "hardwareProfiles", action: "view" },
  { key: "hardwareProfiles.create", module: "hardwareProfiles", action: "create" },
  { key: "hardwareProfiles.edit", module: "hardwareProfiles", action: "edit" },
  { key: "hardwareProfiles.delete", module: "hardwareProfiles", action: "delete" },
  { key: "osBuilder.view", module: "osBuilder", action: "view" },
  { key: "osBuilder.build", module: "osBuilder", action: "build" },
  { key: "osBuilder.publish", module: "osBuilder", action: "publish" },
  { key: "brandManagement.view", module: "brandManagement", action: "view" },
  { key: "brandManagement.edit", module: "brandManagement", action: "edit" },
  { key: "firmwareReleases.view", module: "firmwareReleases", action: "view" },
  { key: "firmwareReleases.manage", module: "firmwareReleases", action: "manage" },
  { key: "auditLogs.view", module: "auditLogs", action: "view" },
  { key: "platformSettings.view", module: "platformSettings", action: "view" },
  { key: "platformSettings.manage", module: "platformSettings", action: "manage" },
] as const;

const CATALOG_KEYS = new Set<string>(PANEL_PERMISSION_CATALOG.map((entry) => entry.key));

/** All catalog keys grouped by module, in catalog order (for the editor UI). */
export function panelPermissionsByModule(): Array<{
  module: PanelModule;
  permissions: PanelPermissionDefinition[];
}> {
  const grouped: Array<{ module: PanelModule; permissions: PanelPermissionDefinition[] }> = [];
  for (const mod of PANEL_MODULES) {
    const permissions = PANEL_PERMISSION_CATALOG.filter((entry) => entry.module === mod);
    if (permissions.length > 0) grouped.push({ module: mod, permissions });
  }
  return grouped;
}

export function isPanelPermissionKey(value: unknown): value is string {
  return typeof value === "string" && CATALOG_KEYS.has(value);
}

/**
 * Validates a permission list arriving from a request body (Owner's editor)
 * or any other untrusted source. Returns the deduplicated, catalog-ordered
 * key set; fails loudly on anything that is not an array of known keys.
 */
export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

export function parsePanelPermissionList(value: unknown): ValidationResult<string[]> {
  if (!Array.isArray(value)) {
    return { ok: false, error: "permissions must be an array of permission keys" };
  }
  if (value.length > PANEL_PERMISSION_CATALOG.length) {
    return { ok: false, error: "permissions array exceeds the catalog size" };
  }
  const seen = new Set<string>();
  for (const entry of value) {
    if (!isPanelPermissionKey(entry)) {
      return { ok: false, error: `unknown permission key: ${String(entry)}` };
    }
    seen.add(entry);
  }
  /* Canonical order = catalog order, so stored values are deterministic. */
  const ordered = PANEL_PERMISSION_CATALOG.filter((entry) => seen.has(entry.key)).map(
    (entry) => entry.key,
  );
  return { ok: true, value: ordered };
}

/**
 * Defensive read of the stored JSON column. Corrupt or tampered rows are
 * filtered down to nothing (fail-closed) instead of throwing — an admin can
 * never gain permissions from malformed data, and list endpoints keep
 * working.
 */
export function readStoredPermissions(raw: string | null | undefined): string[] {
  if (typeof raw !== "string" || raw.length === 0) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const seen = new Set<string>();
  for (const entry of parsed) {
    if (isPanelPermissionKey(entry)) seen.add(entry);
  }
  return PANEL_PERMISSION_CATALOG.filter((entry) => seen.has(entry.key)).map(
    (entry) => entry.key,
  );
}

/** Stable JSON serialization for storage (canonical catalog order enforced upstream). */
export function serializePermissions(permissions: readonly string[]): string {
  return JSON.stringify(permissions);
}
