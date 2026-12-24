import { NextResponse } from "next/server";

import { getDatabase } from "@/db";
import {
  countUsersByRole,
  listManagedUsers,
  parseManagedUserQuery,
  parsePromotePayload,
  promoteCustomerToAdmin,
} from "@/db/queries/admin-management";
import { adminActionErrorResponse } from "@/lib/api/admin-management-http";
import { requireOwner } from "@/lib/api-owner-guard";
import { resolveOwnerDecision } from "@/lib/auth/authorize";

export const dynamic = "force-dynamic";

/**
 * Admin Management collection (Owner-only surface — Admin Phase 2).
 *
 * GET  /api/admin-management?search=&role=  → users list + role counts.
 * POST /api/admin-management               → promote a verified customer to
 *                                            admin (default: no permissions).
 *
 * Every handler is behind requireOwner(): authenticated, non-suspended,
 * role `owner` re-read from the database per request. Promotion decisions
 * (who promoted whom, with which identity) are recorded in the immutable
 * admin_audit_logs table by the query layer.
 */

/** GET /api/admin-management — search users and read role counts. */
export async function GET(request: Request) {
  const denial = await requireOwner();
  if (denial) return denial;

  const url = new URL(request.url);
  const parsed = parseManagedUserQuery({
    search: url.searchParams.get("search"),
    role: url.searchParams.get("role"),
  });
  if (!parsed.ok) {
    return NextResponse.json(
      { error: "validation_failed", message: parsed.error },
      { status: 400 },
    );
  }

  try {
    const db = getDatabase();
    const [items, counts] = await Promise.all([
      listManagedUsers(db, parsed.value),
      countUsersByRole(db),
    ]);
    return NextResponse.json({ items, counts });
  } catch (error) {
    console.error(
      "[api/admin-management] list failed:",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
}

/**
 * POST /api/admin-management — promote a verified customer to admin.
 *
 * Identity is resolved server-side: the acting actor is the authenticated
 * Owner from the authorization decision (never a client-supplied field), so
 * audit attribution cannot be spoofed. Promotion requires: target exists,
 * role is `customer`, email verified, not actively banned. The new admin
 * starts with an EMPTY permission set.
 */
export async function POST(request: Request) {
  const decision = await resolveOwnerDecision();
  if (!decision.allow) {
    /* Mirrors requireOwner()'s fail-closed denial responses exactly — same
     * body shape, messages and status codes as lib/api-owner-guard.ts. */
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const parsed = parsePromotePayload(body);
  if (!parsed.ok) {
    return NextResponse.json(
      { error: "validation_failed", message: parsed.error },
      { status: 400 },
    );
  }

  try {
    const result = await promoteCustomerToAdmin(getDatabase(), {
      targetId: parsed.value.userId,
      actorId: decision.userId,
    });
    if (!result.ok) return adminActionErrorResponse(result.error);
    return NextResponse.json({ item: result.value }, { status: 201 });
  } catch (error) {
    console.error(
      "[api/admin-management] promote failed:",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
}
