import { NextResponse } from "next/server";

import { getDatabase } from "@/db";
import { unsuspendAdminAccess } from "@/db/queries/admin-management";
import { adminActionErrorResponse } from "@/lib/api/admin-management-http";
import { resolveOwnerDecision } from "@/lib/auth/authorize";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin-management/[id]/unsuspend — lift a suspension on an admin
 * account. Owner-only; owner targets are refused by the query layer
 * ("cannot_modify_owner").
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
    const result = await unsuspendAdminAccess(getDatabase(), {
      targetId: id,
      actorId: decision.userId,
    });
    if (!result.ok) return adminActionErrorResponse(result.error);
    return NextResponse.json({ item: result.value });
  } catch (error) {
    console.error(
      "[api/admin-management/[id]/unsuspend] failed:",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
}
