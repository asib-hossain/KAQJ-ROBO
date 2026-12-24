import { NextResponse } from "next/server";

import { getDatabase } from "@/db";
import { revokeAdminAccess } from "@/db/queries/admin-management";
import { adminActionErrorResponse } from "@/lib/api/admin-management-http";
import { resolveOwnerDecision } from "@/lib/auth/authorize";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin-management/[id]/revoke — remove admin access (role back to
 * `customer`, permission row deleted, audit row written). Owner-only.
 *
 * Owner targets are refused by the query layer ("cannot_modify_owner") — an
 * Owner can never be demoted through Admin Management, which structurally
 * upholds "the last active Owner cannot be removed or demoted".
 */
export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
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

  try {
    const result = await revokeAdminAccess(getDatabase(), {
      targetId: id,
      actorId: decision.userId,
    });
    if (!result.ok) return adminActionErrorResponse(result.error);
    return NextResponse.json({ item: result.value });
  } catch (error) {
    console.error(
      "[api/admin-management/[id]/revoke] failed:",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
}
