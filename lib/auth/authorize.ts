import { eq } from "drizzle-orm";

import { getDatabase } from "@/db";
import { adminPermissions, users } from "@/db/schema";
import { readStoredPermissions } from "@/lib/admin/permissions";
import { getAuthSession } from "@/lib/auth/session";

/**
 * M1 — authorization decisions (server-side only).
 *
 * Layered with the admin plugin per decision D5: the plugin gates its own
 * endpoints by `adminRoles: ["owner"]`; every other protected surface calls
 * these helpers, which re-read the authoritative role from the database on
 * every request instead of trusting cached session data. All failures are
 * fail-closed: any error resolving the session or the user row denies access.
 */

export type AccessDecision =
  | { allow: true; userId: string }
  | { allow: false; status: 401 | 403; code: string };

/** Pure decision function — unit-tested without any request context. */
export function resolveOwnerAccess(input: {
  authenticated: boolean;
  userId?: string;
  role?: string | null;
  banned?: boolean | null;
  banExpires?: Date | null;
}): AccessDecision {
  if (!input.authenticated || !input.userId) {
    return { allow: false, status: 401, code: "authentication_required" };
  }
  const banActive =
    input.banned === true &&
    (!input.banExpires || input.banExpires.getTime() > Date.now());
  if (banActive) {
    return { allow: false, status: 403, code: "account_suspended" };
  }
  if (input.role !== "owner") {
    return { allow: false, status: 403, code: "forbidden" };
  }
  return { allow: true, userId: input.userId };
}

/**
 * Resolves the authoritative user row for the current request, re-reading
 * role/ban state from the database. Returns null when there is no valid
 * session, the user row is missing, or resolution fails (fail-closed).
 */
export async function resolveAuthenticatedUser(): Promise<{
  userId: string;
  role: string;
  banned: boolean;
  banExpires: Date | null;
} | null> {
  try {
    const authSession = await getAuthSession();
    if (!authSession?.user?.id) return null;

    const rows = await getDatabase()
      .select({
        id: users.id,
        role: users.role,
        banned: users.banned,
        banExpires: users.banExpires,
      })
      .from(users)
      .where(eq(users.id, authSession.user.id))
      .limit(1);

    const user = rows[0];
    if (!user) return null; /* Session without a user row: deny. */

    return {
      userId: user.id,
      role: user.role,
      banned: user.banned,
      banExpires: user.banExpires ?? null,
    };
  } catch {
    return null; /* Fail-closed. */
  }
}

/** Owner decision for the current request (page guards + API guard). */
export async function resolveOwnerDecision(): Promise<AccessDecision> {
  const user = await resolveAuthenticatedUser();
  if (!user) {
    return { allow: false, status: 401, code: "authentication_required" };
  }
  return resolveOwnerAccess({
    authenticated: true,
    userId: user.userId,
    role: user.role,
    banned: user.banned,
    banExpires: user.banExpires,
  });
}

/**
 * Admin Phase 2 — panel permission decision (pure, unit-testable).
 *
 * Layering with resolveOwnerAccess (which stays unchanged):
 * - the Owner passes unconditionally — full access is a property of the role;
 * - an `admin` passes only when the requested permission key is in the
 *   permission set stored server-side (admin_permissions.permissions);
 * - every other authenticated user (customers included) is denied;
 * - ban state and authentication are checked exactly as before.
 *
 * `permissions` is what the caller resolved from the DATABASE — never from
 * the session token and never from client input. An empty/missing set for an
 * admin is the fail-closed default ("new admins receive no permissions").
 */
export function resolvePanelAccess(input: {
  authenticated: boolean;
  userId?: string;
  role?: string | null;
  banned?: boolean | null;
  banExpires?: Date | null;
  permissions?: readonly string[] | null;
  permission: string;
}): AccessDecision {
  if (!input.authenticated || !input.userId) {
    return { allow: false, status: 401, code: "authentication_required" };
  }
  const banActive =
    input.banned === true &&
    (!input.banExpires || input.banExpires.getTime() > Date.now());
  if (banActive) {
    return { allow: false, status: 403, code: "account_suspended" };
  }
  if (input.role === "owner") {
    return { allow: true, userId: input.userId };
  }
  if (
    input.role === "admin" &&
    Array.isArray(input.permissions) &&
    input.permissions.includes(input.permission)
  ) {
    return { allow: true, userId: input.userId };
  }
  return { allow: false, status: 403, code: "forbidden" };
}

/**
 * Request-level panel permission decision. Re-reads role, ban state AND the
 * admin's permission set from the database on every request (fail-closed).
 * Owners skip the permissions lookup entirely — they always pass.
 */
export async function resolvePanelPermissionDecision(
  permission: string,
): Promise<AccessDecision> {
  const user = await resolveAuthenticatedUser();
  if (!user) {
    return { allow: false, status: 401, code: "authentication_required" };
  }

  let permissions: string[] | null = null;
  if (user.role !== "owner") {
    try {
      const rows = await getDatabase()
        .select({ permissions: adminPermissions.permissions })
        .from(adminPermissions)
        .where(eq(adminPermissions.userId, user.userId))
        .limit(1);
      permissions = rows[0] ? readStoredPermissions(rows[0].permissions) : [];
    } catch {
      /* Fail-closed: any resolution error denies non-owner access. */
      return { allow: false, status: 403, code: "forbidden" };
    }
  }

  return resolvePanelAccess({
    authenticated: true,
    userId: user.userId,
    role: user.role,
    banned: user.banned,
    banExpires: user.banExpires,
    permissions,
    permission,
  });
}

/**
 * Admin Phase 2 — viewer profile for the Admin Panel page guard. Extends the
 * previous owner-only page decision: the Owner sees the full console, an
 * `admin` is admitted with the permissions resolved server-side (the client
 * may only render what was granted — every API enforces independently), and
 * every other authenticated user is denied exactly as before.
 */
export type WorkspaceViewer =
  | {
      allow: true;
      userId: string;
      role: "owner" | "admin";
      permissions: string[];
      emailVerified: boolean;
    }
  | { allow: false; status: 401 | 403; code: string };

export async function resolveWorkspaceViewer(): Promise<WorkspaceViewer> {
  try {
    const authSession = await getAuthSession();
    if (!authSession?.user?.id) {
      return { allow: false, status: 401, code: "authentication_required" };
    }

    const rows = await getDatabase()
      .select({
        id: users.id,
        role: users.role,
        banned: users.banned,
        banExpires: users.banExpires,
        emailVerified: users.emailVerified,
      })
      .from(users)
      .where(eq(users.id, authSession.user.id))
      .limit(1);

    const user = rows[0];
    if (!user) {
      return { allow: false, status: 401, code: "authentication_required" };
    }
    const banActive =
      user.banned && (!user.banExpires || user.banExpires.getTime() > Date.now());
    if (banActive) {
      return { allow: false, status: 403, code: "account_suspended" };
    }
    if (user.role !== "owner" && user.role !== "admin") {
      return { allow: false, status: 403, code: "forbidden" };
    }

    if (user.role === "owner") {
      return {
        allow: true,
        userId: user.id,
        role: "owner",
        permissions: [],
        emailVerified: user.emailVerified,
      };
    }

    const permRows = await getDatabase()
      .select({ permissions: adminPermissions.permissions })
      .from(adminPermissions)
      .where(eq(adminPermissions.userId, user.id))
      .limit(1);
    return {
      allow: true,
      userId: user.id,
      role: "admin",
      permissions: permRows[0] ? readStoredPermissions(permRows[0].permissions) : [],
      emailVerified: user.emailVerified,
    };
  } catch {
    return { allow: false, status: 401, code: "authentication_required" }; /* Fail-closed. */
  }
}

/**
 * Customer decision for protected customer pages: an authenticated,
 * not-banned user with a completed profile (phone collected — Owner
 * Section 4 rule 8). Google first-time users land here until they finish
 * profile completion.
 */
export async function resolveCustomerDecision(): Promise<
  | { allow: true; userId: string; name: string; email: string; phone: string | null }
  | { allow: false; status: 401 | 403; code: string }
> {
  try {
    const authSession = await getAuthSession();
    if (!authSession?.user?.id) {
      return { allow: false, status: 401, code: "authentication_required" };
    }

    const rows = await getDatabase()
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        phone: users.phone,
        role: users.role,
        banned: users.banned,
        banExpires: users.banExpires,
      })
      .from(users)
      .where(eq(users.id, authSession.user.id))
      .limit(1);

    const user = rows[0];
    if (!user) {
      return { allow: false, status: 401, code: "authentication_required" };
    }
    const banActive =
      user.banned && (!user.banExpires || user.banExpires.getTime() > Date.now());
    if (banActive) {
      return { allow: false, status: 403, code: "account_suspended" };
    }
    return {
      allow: true,
      userId: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
    };
  } catch {
    return { allow: false, status: 401, code: "authentication_required" };
  }
}

/**
 * Validates a post-login redirect target: same-origin path only (no scheme,
 * no protocol-relative URLs, no backslashes) so `?next=` can never bounce
 * the user off-site (plan flow F2/F7). Implemented in lib/auth/paths.ts so
 * client components can share the exact same rule without importing any
 * server-only module.
 */
export { isSafeRedirectPath } from "@/lib/auth/paths";
