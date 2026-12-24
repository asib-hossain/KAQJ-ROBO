import { NextResponse } from "next/server";

import { resolveOwnerDecision, resolvePanelPermissionDecision } from "@/lib/auth/authorize";

/**
 * Owner-operation guard for protected API routes.
 *
 * M1 upgrade (plan Section 7.2): the guard resolves the Better Auth session
 * and re-reads the authoritative role from the database on every request.
 *
 * Response contract (fail-closed everywhere):
 * - no valid session                         → 401 authentication_required
 * - session whose user row is missing        → 401 authentication_required
 * - session for a non-owner (customer)       → 403 forbidden
 * - banned (and not expired) account         → 403 account_suspended
 * - any internal error during resolution     → 401 authentication_required
 *
 * Route files keep calling `const denial = await requireOwner(); if (denial)
 * return denial;` unchanged. Hiding admin UI is never relied upon as
 * security: each protected API enforces this check independently.
 */
export async function requireOwner(): Promise<NextResponse | null> {
  const decision = await resolveOwnerDecision();
  if (decision.allow) return null;

  return NextResponse.json(
    {
      error: decision.code,
      message:
        decision.status === 401
          ? "Authentication required. Sign in as the owner to use this endpoint."
          : "You do not have permission to access this resource.",
    },
    { status: decision.status },
  );
}

/**
 * Admin Phase 2 — panel permission guard. Same fail-closed response contract
 * as requireOwner(); the Owner passes unconditionally, while an `admin`
 * passes only when the permission was granted server-side (stored in
 * admin_permissions and re-read from the database on every request).
 * Customers, suspended accounts and unauthenticated callers are rejected
 * with the exact same bodies as before, so existing clients see no change.
 */
export async function requirePanelPermission(
  permission: string,
): Promise<NextResponse | null> {
  const decision = await resolvePanelPermissionDecision(permission);
  if (decision.allow) return null;

  return NextResponse.json(
    {
      error: decision.code,
      message:
        decision.status === 401
          ? "Authentication required. Sign in to use this endpoint."
          : "You do not have permission to access this resource.",
    },
    { status: decision.status },
  );
}
