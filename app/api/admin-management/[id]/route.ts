import { NextResponse } from "next/server";

import { getDatabase } from "@/db";
import {
  getManagedUser,
  listAdminAuditLogs,
  parsePermissionsPayload,
  updateAdminPermissions,
} from "@/db/queries/admin-management";
import { adminActionErrorResponse } from "@/lib/api/admin-management-http";
import { requireOwner } from "@/lib/api-owner-guard";
import { resolveOwnerDecision } from "@/lib/auth/authorize";

export const dynamic = "force-dynamic";

/**
 * Single managed account (Owner-only surface — Admin Phase 2).
 *
 * GET   /api/admin-management/[id]  → account detail + recent audit activity.
 * PATCH /api/admin-management/[id]  → replace the admin's permission set.
 *
 * Every handler is behind requireOwner(). Admins can never reach these
 * endpoints to change their own (or anyone's) permissions, and owner targets
 * are refused by the query layer ("cannot_modify_owner"), so Owner accounts
 * are structurally unreachable here.
 */

type RouteContext = { params: Promise<{ id: string }> };

const RECENT_ACTIVITY_ROWS = 20;

/** GET /api/admin-management/[id] — detail plus recent audit activity. */
export async function GET(_request: Request, context: RouteContext) {
  const denial = await requireOwner();
  if (denial) return denial;

  const { id } = await context.params;

  try {
    const db = getDatabase();
    const item = await getManagedUser(db, id);
    if (!item) {
      return NextResponse.json({ error: "target_not_found" }, { status: 404 });
    }
    const activity = await listAdminAuditLogs(db, {
      userId: id,
      action: null,
      limit: RECENT_ACTIVITY_ROWS,
    });
    return NextResponse.json({ item, activity });
  } catch (error) {
    console.error(
      "[api/admin-management/[id]] get failed:",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
}

/**
 * PATCH /api/admin-management/[id] — replace the permission set with the
 * validated list sent by the Owner's editor. The list is a WHITELISTED,
 * catalog-ordered set (lib/admin/permissions.ts); unknown keys are rejected
 * with 400 before any write, and the before/after sets are recorded in the
 * immutable audit log. The acting actor is the authenticated Owner's
 * server-verified identity — never a client-supplied field.
 */
export async function PATCH(request: Request, context: RouteContext) {
  const decision = await resolveOwnerDecision();
  if (!decision.allow) {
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

  const { id } = await context.params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const parsed = parsePermissionsPayload(body);
  if (!parsed.ok) {
    return NextResponse.json(
      { error: "validation_failed", message: parsed.error },
      { status: 400 },
    );
  }

  try {
    const result = await updateAdminPermissions(getDatabase(), {
      targetId: id,
      actorId: decision.userId,
      permissions: parsed.value.permissions,
    });
    if (!result.ok) return adminActionErrorResponse(result.error);
    return NextResponse.json({ item: result.value });
  } catch (error) {
    console.error(
      "[api/admin-management/[id]] patch failed:",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
}
