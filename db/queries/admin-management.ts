import { and, desc, eq, sql } from "drizzle-orm";

import type { Database } from "../index";
import { adminAuditLogs, adminPermissions, sessions, users, type User } from "../schema";
import {
  parsePanelPermissionList,
  readStoredPermissions,
  serializePermissions,
} from "@/lib/admin/permissions";

/**
 * Admin Phase 2 — server-side data access for Admin Management (role and
 * permission governance). Follows the hardware-profiles conventions: all
 * input is validated here, route handlers never pass raw request bodies to
 * the database, and every database call is parameterized by Drizzle.
 *
 * Security model (server-enforced, fail-closed):
 * - Only `customer` accounts can be promoted, and only when their email is
 *   verified and the account is not actively banned.
 * - Only rows whose `users.role` is `admin` can be edited, suspended or
 *   revoked here; `owner` rows are refused outright ("cannot_modify_owner")
 *   so this module can never touch the last active Owner.
 * - Newly promoted admins start with an EMPTY permission set; permissions
 *   are whitelisted against the catalog in lib/admin/permissions.ts.
 * - Every mutation writes an immutable row to admin_audit_logs (INSERT-only
 *   table — no update/delete code path exists for it).
 * - The last active Owner is additionally protected against Better Auth
 *   admin-endpoint demotion/ban/removal (see isLastActiveOwnerActionBlocked,
 *   wired into lib/auth.ts before-hooks).
 */

export type ManagedUserRecord = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: string;
  emailVerified: boolean;
  banned: boolean;
  banReason: string | null;
  createdAt: string;
  admin: {
    permissions: string[];
    grantedBy: string | null;
    grantedAt: string | null;
    updatedAt: string | null;
  } | null;
};

export type AdminAuditRecord = {
  id: string;
  action: string;
  actorId: string | null;
  targetUserId: string | null;
  details: Record<string, unknown>;
  createdAt: string;
};

export type ManagedUserRoleFilter = "all" | "owner" | "admin" | "customer";

/** Immutable audit actions (the only values ever written to admin_audit_logs.action). */
export const ADMIN_AUDIT_ACTIONS = {
  promoted: "admin_promoted",
  permissionsUpdated: "admin_permissions_updated",
  revoked: "admin_revoked",
  suspended: "admin_suspended",
  unsuspended: "admin_unsuspended",
  /* ENV-based Owner Bootstrap (docs/OWNER-BOOTSTRAP.md) — one-time primary
   * owner provisioning; refusals of secret-authenticated attempts are also
   * recorded so every bootstrap attempt is visible in the trail. */
  ownerBootstrapCompleted: "owner_bootstrap_completed",
  ownerBootstrapRefused: "owner_bootstrap_refused",
} as const;

export type AdminAuditAction = (typeof ADMIN_AUDIT_ACTIONS)[keyof typeof ADMIN_AUDIT_ACTIONS];

/** Domain errors carried to the route layer, which maps them onto HTTP statuses. */
export type AdminActionErrorCode =
  | "target_not_found"
  | "target_not_customer"
  | "already_admin"
  | "cannot_modify_owner"
  | "target_not_admin"
  | "email_not_verified"
  | "target_suspended";

export type AdminActionResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: AdminActionErrorCode };

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

const MAX_LIST_ROWS = 200;
const MAX_SEARCH_LENGTH = 100;
const MAX_BAN_REASON_LENGTH = 300;
const MAX_AUDIT_ROWS = 200;

function isValidId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9-]{1,64}$/.test(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/* ------------------------------------------------------------------ */
/* Payload validation                                                  */
/* ------------------------------------------------------------------ */

/** POST /api/admin-management — promote a verified customer to admin. */
export function parsePromotePayload(body: unknown): ValidationResult<{ userId: string }> {
  if (!isPlainObject(body)) {
    return { ok: false, error: "request body must be a JSON object" };
  }
  if (!isValidId(body.userId)) {
    return { ok: false, error: "userId must be an id string of at most 64 characters (letters, digits, dashes)" };
  }
  return { ok: true, value: { userId: body.userId } };
}

/**
 * PATCH /api/admin-management/[id] — replace an admin's permission set.
 * Every entry must be a catalog key; the stored value is normalized to
 * catalog order so the column is deterministic.
 */
export function parsePermissionsPayload(body: unknown): ValidationResult<{ permissions: string[] }> {
  if (!isPlainObject(body)) {
    return { ok: false, error: "request body must be a JSON object" };
  }
  const parsed = parsePanelPermissionList(body.permissions);
  if (!parsed.ok) return parsed;
  return { ok: true, value: { permissions: parsed.value } };
}

/** POST .../suspend — optional reason, stored in users.ban_reason + audit. */
export function parseSuspendPayload(body: unknown): ValidationResult<{ reason: string | null }> {
  if (body === undefined || body === null) {
    return { ok: true, value: { reason: null } };
  }
  if (!isPlainObject(body)) {
    return { ok: false, error: "request body must be a JSON object" };
  }
  if (body.reason === undefined || body.reason === null) {
    return { ok: true, value: { reason: null } };
  }
  if (typeof body.reason !== "string") {
    return { ok: false, error: "reason must be a string" };
  }
  const reason = body.reason.trim();
  if (reason.length > MAX_BAN_REASON_LENGTH) {
    return { ok: false, error: `reason must be at most ${MAX_BAN_REASON_LENGTH} characters` };
  }
  return { ok: true, value: { reason: reason.length > 0 ? reason : null } };
}

/** GET /api/admin-management — list/search query validation. */
export function parseManagedUserQuery(params: {
  search?: string | null;
  role?: string | null;
}): ValidationResult<{ search: string | null; role: ManagedUserRoleFilter }> {
  let search: string | null = null;
  if (params.search !== undefined && params.search !== null) {
    if (typeof params.search !== "string") {
      return { ok: false, error: "search must be a string" };
    }
    const trimmed = params.search.trim().replace(/[\u0000-\u001f\u007f]/g, "");
    if (trimmed.length > MAX_SEARCH_LENGTH) {
      return { ok: false, error: `search must be at most ${MAX_SEARCH_LENGTH} characters` };
    }
    search = trimmed.length > 0 ? trimmed : null;
  }
  const role = params.role === undefined || params.role === null || params.role === ""
    ? "all"
    : params.role;
  if (role !== "all" && role !== "owner" && role !== "admin" && role !== "customer") {
    return { ok: false, error: "role must be one of all|owner|admin|customer" };
  }
  return { ok: true, value: { search, role: role as ManagedUserRoleFilter } };
}

/** GET /api/admin-audit — query validation. */
export function parseAuditQuery(params: {
  userId?: string | null;
  action?: string | null;
  limit?: string | null;
}): ValidationResult<{ userId: string | null; action: string | null; limit: number }> {
  let userId: string | null = null;
  if (params.userId !== undefined && params.userId !== null && params.userId !== "") {
    if (!isValidId(params.userId)) {
      return { ok: false, error: "userId must be an id string" };
    }
    userId = params.userId;
  }
  let action: string | null = null;
  if (params.action !== undefined && params.action !== null && params.action !== "") {
    const validActions = new Set<string>(Object.values(ADMIN_AUDIT_ACTIONS));
    if (typeof params.action !== "string" || !validActions.has(params.action)) {
      return { ok: false, error: "action must be a known admin audit action" };
    }
    action = params.action;
  }
  let limit = 50;
  if (params.limit !== undefined && params.limit !== null && params.limit !== "") {
    const parsed = Number.parseInt(params.limit, 10);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_AUDIT_ROWS) {
      return { ok: false, error: `limit must be an integer between 1 and ${MAX_AUDIT_ROWS}` };
    }
    limit = parsed;
  }
  return { ok: true, value: { userId, action, limit } };
}

/* ------------------------------------------------------------------ */
/* Reads                                                               */
/* ------------------------------------------------------------------ */

function toManagedUserRecord(
  row: User,
  permissionRow: {
    permissions: string | null;
    grantedBy: string | null;
    grantedAt: Date | null;
    updatedAt: Date | null;
  } | null,
): ManagedUserRecord {
  /* Permission metadata is only ever exposed for admin rows — a stray
   * permissions row on a customer/owner account is ignored. */
  const adminMeta =
    row.role === "admin" && permissionRow
      ? {
          permissions: readStoredPermissions(permissionRow.permissions),
          grantedBy: permissionRow.grantedBy,
          grantedAt: permissionRow.grantedAt ? permissionRow.grantedAt.toISOString() : null,
          updatedAt: permissionRow.updatedAt ? permissionRow.updatedAt.toISOString() : null,
        }
      : null;

  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    emailVerified: row.emailVerified,
    banned: row.banned,
    banReason: row.banReason,
    createdAt: row.createdAt.toISOString(),
    admin: adminMeta,
  };
}

/**
 * Lists users for the Admin Management console (Owner-only API), newest
 * accounts first, optionally filtered by search text (email, name or
 * account id) and role. Capped at MAX_LIST_ROWS — the console is search-
 * driven, not an unbounded directory.
 */
export async function listManagedUsers(
  db: Database,
  query: { search: string | null; role: ManagedUserRoleFilter },
): Promise<ManagedUserRecord[]> {
  const conditions = [];
  if (query.role !== "all") {
    conditions.push(eq(users.role, query.role));
  }
  if (query.search) {
    const pattern = `%${query.search.toLowerCase()}%`;
    conditions.push(
      sql`(lower(${users.email}) LIKE ${pattern} OR lower(${users.name}) LIKE ${pattern} OR lower(${users.id}) LIKE ${pattern})`,
    );
  }

  const rows = await db
    .select({
      user: users,
      permissions: adminPermissions.permissions,
      grantedBy: adminPermissions.grantedBy,
      grantedAt: adminPermissions.grantedAt,
      permUpdatedAt: adminPermissions.updatedAt,
    })
    .from(users)
    .leftJoin(adminPermissions, eq(adminPermissions.userId, users.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(users.createdAt))
    .limit(MAX_LIST_ROWS);

  return rows.map((entry) =>
    toManagedUserRecord(entry.user, {
      permissions: entry.permissions,
      grantedBy: entry.grantedBy,
      grantedAt: entry.grantedAt,
      updatedAt: entry.permUpdatedAt,
    }),
  );
}

/** Role counts for the console badges (owners / admins / customers). */
export async function countUsersByRole(
  db: Database,
): Promise<{ owner: number; admin: number; customer: number }> {
  const rows = await db
    .select({ role: users.role, count: sql<number>`count(*)` })
    .from(users)
    .groupBy(users.role);
  const counts = { owner: 0, admin: 0, customer: 0 };
  for (const row of rows) {
    if (row.role === "owner") counts.owner = Number(row.count);
    if (row.role === "admin") counts.admin = Number(row.count);
    if (row.role === "customer") counts.customer = Number(row.count);
  }
  return counts;
}

/** One user with admin metadata, or null. */
export async function getManagedUser(
  db: Database,
  id: string,
): Promise<ManagedUserRecord | null> {
  const rows = await db
    .select({
      user: users,
      permissions: adminPermissions.permissions,
      grantedBy: adminPermissions.grantedBy,
      grantedAt: adminPermissions.grantedAt,
      permUpdatedAt: adminPermissions.updatedAt,
    })
    .from(users)
    .leftJoin(adminPermissions, eq(adminPermissions.userId, users.id))
    .where(eq(users.id, id))
    .limit(1);
  const entry = rows[0];
  if (!entry) return null;
  return toManagedUserRecord(entry.user, {
    permissions: entry.permissions,
    grantedBy: entry.grantedBy,
    grantedAt: entry.grantedAt,
    updatedAt: entry.permUpdatedAt,
  });
}

/**
 * Minimal authoritative policy read for a single account (role, ban state,
 * email verification). Used by the Better Auth before-hooks in lib/auth.ts
 * to enforce the platform rules on Better Auth admin endpoints:
 * - the last active Owner can never be demoted, banned or removed;
 * - `admin` can only be granted through set-role to an email-verified
 *   account (same rule as the Admin Management promotion path).
 */
export type UserPolicyRow = {
  role: string;
  banned: boolean;
  banExpires: Date | null;
  emailVerified: boolean;
};

export async function readUserPolicyRow(
  db: Database,
  id: string,
): Promise<UserPolicyRow | null> {
  const rows = await db
    .select({
      role: users.role,
      banned: users.banned,
      banExpires: users.banExpires,
      emailVerified: users.emailVerified,
    })
    .from(users)
    .where(eq(users.id, id))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return {
    role: row.role,
    banned: row.banned,
    banExpires: row.banExpires ?? null,
    emailVerified: row.emailVerified,
  };
}

/**
 * Active = role owner and not currently banned (a ban in the past no longer
 * counts). The result INCLUDES the target when the target itself is an
 * active owner — callers compare against the number of remaining owners.
 */
export async function countActiveOwners(db: Database): Promise<number> {
  const rows = await db
    .select({ banned: users.banned, banExpires: users.banExpires })
    .from(users)
    .where(eq(users.role, "owner"));
  const now = Date.now();
  return rows.filter(
    (row) => !row.banned || (row.banExpires !== null && row.banExpires.getTime() <= now),
  ).length;
}

/**
 * True when the requested action would remove the LAST active Owner from
 * the platform. Structurally the Admin Management mutations already refuse
 * owner rows ("cannot_modify_owner"); this guard additionally covers the
 * Better Auth admin endpoints (set-role / ban-user / remove-user) wired
 * through lib/auth.ts hooks, so the protection holds no matter which
 * owner-only surface is used. Every guarded action (demotion, ban, removal)
 * blocks identically when the target is the only active Owner. Fails
 * closed: resolution errors count as "blocked".
 */
export async function isLastActiveOwnerActionBlocked(
  db: Database,
  targetId: string,
): Promise<boolean> {
  try {
    const rows = await db
      .select({ role: users.role, banned: users.banned, banExpires: users.banExpires })
      .from(users)
      .where(eq(users.id, targetId))
      .limit(1);
    const target = rows[0];
    if (!target || target.role !== "owner") return false;

    const now = Date.now();
    const targetActive =
      !target.banned ||
      (target.banExpires !== null && target.banExpires.getTime() <= now);
    /* Ban/removal/demotion of an already-inactive owner changes nothing. */
    if (!targetActive) return false;

    const activeOwners = await countActiveOwners(db);
    return activeOwners <= 1;
  } catch {
    return true; /* Fail-closed. */
  }
}

/* ------------------------------------------------------------------ */
/* Audit helper (INSERT-only)                                          */
/* ------------------------------------------------------------------ */

type AuditEventInput = {
  actorId: string;
  actorEmail: string | null;
  targetId: string;
  targetEmail: string;
  targetName: string;
  extra?: Record<string, unknown>;
};

function auditDetails(input: AuditEventInput): Record<string, unknown> {
  return {
    targetEmail: input.targetEmail,
    targetName: input.targetName,
    actorEmail: input.actorEmail,
    ...(input.extra ?? {}),
  };
}

async function readActorEmail(db: Database, actorId: string): Promise<string | null> {
  const rows = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, actorId))
    .limit(1);
  return rows[0]?.email ?? null;
}

/* ------------------------------------------------------------------ */
/* Mutations (each atomic: role change + permission row + audit row)   */
/* ------------------------------------------------------------------ */

/**
 * Promotes a verified, non-banned CUSTOMER to the `admin` role with an
 * empty permission set. Refuses owners (cannot_modify_owner) — the Owner
 * identity is untouchable through this module — and already-admin targets.
 */
export async function promoteCustomerToAdmin(
  db: Database,
  input: { targetId: string; actorId: string },
): Promise<AdminActionResult<ManagedUserRecord>> {
  return db.transaction(async (tx) => {
    const rows = await tx.select().from(users).where(eq(users.id, input.targetId)).limit(1);
    const target = rows[0];
    if (!target) return { ok: false as const, error: "target_not_found" as const };
    if (target.role === "owner") {
      return { ok: false as const, error: "cannot_modify_owner" as const };
    }
    if (target.role !== "customer") {
      return { ok: false as const, error: "already_admin" as const };
    }
    if (!target.emailVerified) {
      return { ok: false as const, error: "email_not_verified" as const };
    }
    const now = Date.now();
    const suspended =
      target.banned &&
      (target.banExpires === null || target.banExpires.getTime() > now);
    if (suspended) {
      return { ok: false as const, error: "target_suspended" as const };
    }

    const actorEmail = await readActorEmail(tx as unknown as Database, input.actorId);

    await tx.insert(adminPermissions).values({
      userId: target.id,
      permissions: serializePermissions([]),
      grantedBy: input.actorId,
      updatedAt: new Date(),
    });
    await tx
      .update(users)
      .set({ role: "admin", updatedAt: new Date() })
      .where(eq(users.id, target.id));
    await tx.insert(adminAuditLogs).values({
      action: ADMIN_AUDIT_ACTIONS.promoted,
      actorId: input.actorId,
      targetUserId: target.id,
      details: JSON.stringify(
        auditDetails({
          actorId: input.actorId,
          actorEmail,
          targetId: target.id,
          targetEmail: target.email,
          targetName: target.name,
          extra: { fromRole: "customer", toRole: "admin", permissions: [] },
        }),
      ),
    });

    return {
      ok: true as const,
      value: toManagedUserRecord(
        { ...target, role: "admin" },
        {
          permissions: serializePermissions([]),
          grantedBy: input.actorId,
          grantedAt: new Date(),
          updatedAt: new Date(),
        },
      ),
    };
  });
}

/**
 * Replaces an admin's permission set (Owner action). The target must be an
 * admin; owners and customers are refused. The stored list is validated and
 * catalog-ordered by parsePermissionsPayload upstream.
 */
export async function updateAdminPermissions(
  db: Database,
  input: { targetId: string; actorId: string; permissions: string[] },
): Promise<AdminActionResult<ManagedUserRecord>> {
  return db.transaction(async (tx) => {
    const rows = await tx.select().from(users).where(eq(users.id, input.targetId)).limit(1);
    const target = rows[0];
    if (!target) return { ok: false as const, error: "target_not_found" as const };
    if (target.role === "owner") {
      return { ok: false as const, error: "cannot_modify_owner" as const };
    }
    if (target.role !== "admin") {
      return { ok: false as const, error: "target_not_admin" as const };
    }

    const permRows = await tx
      .select({
        permissions: adminPermissions.permissions,
        grantedBy: adminPermissions.grantedBy,
        grantedAt: adminPermissions.grantedAt,
      })
      .from(adminPermissions)
      .where(eq(adminPermissions.userId, target.id))
      .limit(1);
    const before = permRows[0]
      ? readStoredPermissions(permRows[0].permissions)
      : [];

    const actorEmail = await readActorEmail(tx as unknown as Database, input.actorId);
    const serialized = serializePermissions(input.permissions);
    const now = new Date();

    if (permRows[0]) {
      await tx
        .update(adminPermissions)
        .set({ permissions: serialized, updatedBy: input.actorId, updatedAt: now })
        .where(eq(adminPermissions.userId, target.id));
    } else {
      /* Defensive: promote() always creates the row; a missing row means it
       * was removed out-of-band. Recreate it with real promotion metadata. */
      await tx.insert(adminPermissions).values({
        userId: target.id,
        permissions: serialized,
        grantedBy: input.actorId,
        updatedAt: now,
      });
    }

    await tx.insert(adminAuditLogs).values({
      action: ADMIN_AUDIT_ACTIONS.permissionsUpdated,
      actorId: input.actorId,
      targetUserId: target.id,
      details: JSON.stringify(
        auditDetails({
          actorId: input.actorId,
          actorEmail,
          targetId: target.id,
          targetEmail: target.email,
          targetName: target.name,
          extra: { permissionsBefore: before, permissionsAfter: input.permissions },
        }),
      ),
    });

    return {
      ok: true as const,
      value: toManagedUserRecord(target, {
        permissions: serialized,
        grantedBy: permRows[0]?.grantedBy ?? input.actorId,
        grantedAt: permRows[0]?.grantedAt ?? null,
        updatedAt: now,
      }),
    };
  });
}

/**
 * Revokes admin access: role back to `customer`, permission row deleted,
 * audit row written. Refuses owner targets outright — combined with
 * isLastActiveOwnerActionBlocked (Better Auth surfaces) this enforces
 * "the last active Owner cannot be demoted".
 */
export async function revokeAdminAccess(
  db: Database,
  input: { targetId: string; actorId: string },
): Promise<AdminActionResult<ManagedUserRecord>> {
  return db.transaction(async (tx) => {
    const rows = await tx.select().from(users).where(eq(users.id, input.targetId)).limit(1);
    const target = rows[0];
    if (!target) return { ok: false as const, error: "target_not_found" as const };
    if (target.role === "owner") {
      return { ok: false as const, error: "cannot_modify_owner" as const };
    }
    if (target.role !== "admin") {
      return { ok: false as const, error: "target_not_admin" as const };
    }

    const actorEmail = await readActorEmail(tx as unknown as Database, input.actorId);

    await tx
      .update(users)
      .set({ role: "customer", updatedAt: new Date() })
      .where(eq(users.id, target.id));
    await tx.delete(adminPermissions).where(eq(adminPermissions.userId, target.id));
    await tx.insert(adminAuditLogs).values({
      action: ADMIN_AUDIT_ACTIONS.revoked,
      actorId: input.actorId,
      targetUserId: target.id,
      details: JSON.stringify(
        auditDetails({
          actorId: input.actorId,
          actorEmail,
          targetId: target.id,
          targetEmail: target.email,
          targetName: target.name,
          extra: { fromRole: "admin", toRole: "customer" },
        }),
      ),
    });

    return {
      ok: true as const,
      value: toManagedUserRecord({ ...target, role: "customer" }, null),
    };
  });
}

/**
 * Suspends an admin (Better Auth ban semantics: banned flag + reason, no
 * expiry — permanent until unsuspended) and revokes every live session, so
 * the suspension takes effect immediately even before guards re-read state.
 */
export async function suspendAdminAccess(
  db: Database,
  input: { targetId: string; actorId: string; reason: string | null },
): Promise<AdminActionResult<ManagedUserRecord>> {
  return db.transaction(async (tx) => {
    const rows = await tx.select().from(users).where(eq(users.id, input.targetId)).limit(1);
    const target = rows[0];
    if (!target) return { ok: false as const, error: "target_not_found" as const };
    if (target.role === "owner") {
      return { ok: false as const, error: "cannot_modify_owner" as const };
    }
    if (target.role !== "admin") {
      return { ok: false as const, error: "target_not_admin" as const };
    }

    const actorEmail = await readActorEmail(tx as unknown as Database, input.actorId);
    const now = new Date();

    await tx
      .update(users)
      .set({
        banned: true,
        banReason: input.reason ?? "suspended_by_owner",
        banExpires: null,
        updatedAt: now,
      })
      .where(eq(users.id, target.id));
    await tx.delete(sessions).where(eq(sessions.userId, target.id));
    await tx.insert(adminAuditLogs).values({
      action: ADMIN_AUDIT_ACTIONS.suspended,
      actorId: input.actorId,
      targetUserId: target.id,
      details: JSON.stringify(
        auditDetails({
          actorId: input.actorId,
          actorEmail,
          targetId: target.id,
          targetEmail: target.email,
          targetName: target.name,
          extra: { reason: input.reason, sessionsRevoked: true },
        }),
      ),
    });

    return {
      ok: true as const,
      value: toManagedUserRecord(
        {
          ...target,
          banned: true,
          banReason: input.reason ?? "suspended_by_owner",
          banExpires: null,
        },
        null,
      ),
    };
  });
}

/** Lifts a suspension on an admin account. */
export async function unsuspendAdminAccess(
  db: Database,
  input: { targetId: string; actorId: string },
): Promise<AdminActionResult<ManagedUserRecord>> {
  return db.transaction(async (tx) => {
    const rows = await tx.select().from(users).where(eq(users.id, input.targetId)).limit(1);
    const target = rows[0];
    if (!target) return { ok: false as const, error: "target_not_found" as const };
    if (target.role === "owner") {
      return { ok: false as const, error: "cannot_modify_owner" as const };
    }
    if (target.role !== "admin") {
      return { ok: false as const, error: "target_not_admin" as const };
    }

    const actorEmail = await readActorEmail(tx as unknown as Database, input.actorId);

    await tx
      .update(users)
      .set({ banned: false, banReason: null, banExpires: null, updatedAt: new Date() })
      .where(eq(users.id, target.id));
    await tx.insert(adminAuditLogs).values({
      action: ADMIN_AUDIT_ACTIONS.unsuspended,
      actorId: input.actorId,
      targetUserId: target.id,
      details: JSON.stringify(
        auditDetails({
          actorId: input.actorId,
          actorEmail,
          targetId: target.id,
          targetEmail: target.email,
          targetName: target.name,
        }),
      ),
    });

    return {
      ok: true as const,
      value: toManagedUserRecord(
        { ...target, banned: false, banReason: null, banExpires: null },
        null,
      ),
    };
  });
}

/* ------------------------------------------------------------------ */
/* Audit reads                                                         */
/* ------------------------------------------------------------------ */

function toAuditRecord(row: {
  id: string;
  action: string;
  actorId: string | null;
  targetUserId: string | null;
  details: string;
  createdAt: Date;
}): AdminAuditRecord {
  let details: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(row.details);
    if (isPlainObject(parsed)) details = parsed;
  } catch {
    /* Corrupt row keeps an empty details object — the record still lists. */
  }
  return {
    id: row.id,
    action: row.action,
    actorId: row.actorId,
    targetUserId: row.targetUserId,
    details,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Audit trail reads (GET /api/admin-audit). Immutable rows, newest first.
 * Optional filters: target user, exact action, row limit.
 */
export async function listAdminAuditLogs(
  db: Database,
  query: { userId: string | null; action: string | null; limit: number },
): Promise<AdminAuditRecord[]> {
  const conditions = [];
  if (query.userId) conditions.push(eq(adminAuditLogs.targetUserId, query.userId));
  if (query.action) conditions.push(eq(adminAuditLogs.action, query.action));

  const rows = await db
    .select()
    .from(adminAuditLogs)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(adminAuditLogs.createdAt))
    .limit(query.limit);

  return rows.map(toAuditRecord);
}
