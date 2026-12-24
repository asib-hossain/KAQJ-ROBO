import { describe, expect, it } from "vitest";

import {
  PANEL_MODULES,
  PANEL_PERMISSION_CATALOG,
  isPanelPermissionKey,
  panelPermissionsByModule,
  parsePanelPermissionList,
  readStoredPermissions,
  serializePermissions,
} from "@/lib/admin/permissions";
import { resolvePanelAccess } from "@/lib/auth/authorize";

/**
 * Admin Phase 2 unit suite — the pure permission catalog and the pure
 * panel-access decision. No database, no request context: these pin the
 * fail-closed rules every server surface depends on.
 */

describe("panel permission catalog", () => {
  it("contains only known modules and actions with unique keys", () => {
    const keys = new Set<string>();
    for (const entry of PANEL_PERMISSION_CATALOG) {
      expect(PANEL_MODULES).toContain(entry.module);
      expect(["view", "create", "edit", "delete", "manage", "build", "publish"]).toContain(entry.action);
      expect(entry.key).toBe(`${entry.module}.${entry.action}`);
      expect(keys.has(entry.key)).toBe(false);
      keys.add(entry.key);
    }
    expect(keys.size).toBe(PANEL_PERMISSION_CATALOG.length);
    expect(keys.size).toBeGreaterThan(0);
  });

  it("defines the full permission surface from the spec", () => {
    const keys = PANEL_PERMISSION_CATALOG.map((entry) => entry.key);
    for (const key of [
      "dashboard.view",
      "userManagement.view",
      "userManagement.manage",
      "robotModels.view",
      "robotModels.manage",
      "hardwareProfiles.view",
      "hardwareProfiles.create",
      "hardwareProfiles.edit",
      "hardwareProfiles.delete",
      "osBuilder.view",
      "osBuilder.build",
      "osBuilder.publish",
      "brandManagement.view",
      "brandManagement.edit",
      "firmwareReleases.view",
      "firmwareReleases.manage",
      "auditLogs.view",
      "platformSettings.view",
      "platformSettings.manage",
    ]) {
      expect(keys).toContain(key);
    }
  });

  it("groups permissions by module without dropping any entry", () => {
    const groups = panelPermissionsByModule();
    const total = groups.reduce((sum, group) => sum + group.permissions.length, 0);
    expect(total).toBe(PANEL_PERMISSION_CATALOG.length);
    expect(groups.map((group) => group.module)).toEqual([...PANEL_MODULES]);
  });

  it("recognizes exactly the catalog keys", () => {
    expect(isPanelPermissionKey("hardwareProfiles.edit")).toBe(true);
    expect(isPanelPermissionKey("hardwareProfiles.owner")).toBe(false);
    expect(isPanelPermissionKey("*")).toBe(false);
    expect(isPanelPermissionKey(42)).toBe(false);
    expect(isPanelPermissionKey(null)).toBe(false);
  });
});

describe("parsePanelPermissionList (server-side whitelist)", () => {
  it("accepts known keys, dedupes and re-orders canonically", () => {
    const parsed = parsePanelPermissionList([
      "hardwareProfiles.edit",
      "auditLogs.view",
      "dashboard.view",
      "hardwareProfiles.edit",
    ]);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value).toEqual([
        "dashboard.view",
        "hardwareProfiles.edit",
        "auditLogs.view",
      ]);
    }
  });

  it("rejects non-arrays, unknown keys and oversized lists", () => {
    expect(parsePanelPermissionList("dashboard.view").ok).toBe(false);
    expect(parsePanelPermissionList(["not.a.permission"]).ok).toBe(false);
    expect(parsePanelPermissionList(["dashboard.view", 42]).ok).toBe(false);
    const oversized = PANEL_PERMISSION_CATALOG.map((entry) => entry.key).concat(["dashboard.view"]);
    expect(parsePanelPermissionList(oversized).ok).toBe(false);
  });

  it("accepts an empty list (revoking every permission is legal)", () => {
    const parsed = parsePanelPermissionList([]);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.value).toEqual([]);
  });
});

describe("readStoredPermissions (defensive column read)", () => {
  it("parses valid stored JSON and filters unknown keys", () => {
    expect(readStoredPermissions('["dashboard.view","bogus.key"]')).toEqual(["dashboard.view"]);
  });

  it("returns an empty list for corrupt, non-array or missing data (fail-closed)", () => {
    expect(readStoredPermissions("{not-json")).toEqual([]);
    expect(readStoredPermissions('"dashboard.view"')).toEqual([]);
    expect(readStoredPermissions("42")).toEqual([]);
    expect(readStoredPermissions(null)).toEqual([]);
    expect(readStoredPermissions(undefined)).toEqual([]);
    expect(readStoredPermissions("")).toEqual([]);
  });

  it("round-trips through serializePermissions", () => {
    const permissions = ["dashboard.view", "hardwareProfiles.view"];
    expect(readStoredPermissions(serializePermissions(permissions))).toEqual(permissions);
  });
});

describe("resolvePanelAccess (pure decision)", () => {
  const base = {
    authenticated: true,
    userId: "u1",
    banned: false,
    banExpires: null,
  };

  it("denies unauthenticated callers with 401", () => {
    expect(resolvePanelAccess({ ...base, authenticated: false, permission: "dashboard.view" })).toEqual({
      allow: false,
      status: 401,
      code: "authentication_required",
    });
  });

  it("denies actively banned callers with account_suspended — even owners", () => {
    expect(
      resolvePanelAccess({ ...base, role: "owner", banned: true, permission: "dashboard.view" }),
    ).toEqual({ allow: false, status: 403, code: "account_suspended" });
  });

  it("lets an expired ban pass as inactive", () => {
    const decision = resolvePanelAccess({
      ...base,
      role: "admin",
      banned: true,
      banExpires: new Date(Date.now() - 1000),
      permissions: ["dashboard.view"],
      permission: "dashboard.view",
    });
    expect(decision).toEqual({ allow: true, userId: "u1" });
  });

  it("the owner passes for ANY permission without a stored set", () => {
    expect(
      resolvePanelAccess({ ...base, role: "owner", permission: "platformSettings.manage" }),
    ).toEqual({ allow: true, userId: "u1" });
    expect(
      resolvePanelAccess({ ...base, role: "owner", permissions: [], permission: "osBuilder.build" }),
    ).toEqual({ allow: true, userId: "u1" });
  });

  it("an admin passes only with the exact granted permission", () => {
    expect(
      resolvePanelAccess({
        ...base,
        role: "admin",
        permissions: ["hardwareProfiles.view"],
        permission: "hardwareProfiles.view",
      }),
    ).toEqual({ allow: true, userId: "u1" });

    expect(
      resolvePanelAccess({
        ...base,
        role: "admin",
        permissions: ["hardwareProfiles.view"],
        permission: "hardwareProfiles.delete",
      }),
    ).toEqual({ allow: false, status: 403, code: "forbidden" });
  });

  it("an admin with an empty, missing or corrupt set is denied (fail-closed default)", () => {
    for (const permissions of [[], null, undefined]) {
      expect(
        resolvePanelAccess({ ...base, role: "admin", permissions, permission: "dashboard.view" }),
      ).toEqual({ allow: false, status: 403, code: "forbidden" });
    }
  });

  it("customers and unknown roles are denied", () => {
    expect(
      resolvePanelAccess({ ...base, role: "customer", permissions: ["dashboard.view"], permission: "dashboard.view" }),
    ).toEqual({ allow: false, status: 403, code: "forbidden" });
    expect(
      resolvePanelAccess({ ...base, role: "superadmin", permissions: ["dashboard.view"], permission: "dashboard.view" }),
    ).toEqual({ allow: false, status: 403, code: "forbidden" });
    expect(resolvePanelAccess({ ...base, role: null, permission: "dashboard.view" })).toEqual({
      allow: false,
      status: 403,
      code: "forbidden",
    });
  });
});
