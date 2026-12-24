import { NextResponse } from "next/server";

import { getDatabase } from "@/db";
import { parseSuspendPayload, suspendAdminAccess } from "@/db/queries/admin-management";
import { adminActionErrorResponse } from "@/lib/api/admin-management-http";
import { resolveOwnerDecision } from "@/lib/auth/authorize";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin-management/[id]/suspend — suspend an admin account
 * (banned flag + reason, permanent until unsuspended) and revoke every live
 * session so the suspension is immediate. Owner-only; owner targets are
 * refused by the query layer ("cannot_modify_owner").
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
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

  let body: unknown = undefined;
  try {
    const raw = await request.text();
    if (raw.trim().length > 0) {
      body = JSON.parse(raw);
    }
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const parsed = parseSuspendPayload(body);
  if (!parsed.ok) {
    return NextResponse.json(
      { error: "validation_failed", message: parsed.error },
      { status: 400 },
    );
  }

  try {
    const result = await suspendAdminAccess(getDatabase(), {
      targetId: id,
      actorId: decision.userId,
      reason: parsed.value.reason,
    });
    if (!result.ok) return adminActionErrorResponse(result.error);
    return NextResponse.json({ item: result.value });
  } catch (error) {
    console.error(
      "[api/admin-management/[id]/suspend] failed:",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
}
