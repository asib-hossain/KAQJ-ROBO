import { NextResponse } from "next/server";

import { getDatabase } from "@/db";
import {
  createHardwareProfile,
  isUniqueConstraintError,
  listHardwareProfiles,
  parseCreatePayload,
} from "@/db/queries/hardware-profiles";
import { requireOwner } from "@/lib/api-owner-guard";
import { resolveOwnerDecision } from "@/lib/auth/authorize";

export const dynamic = "force-dynamic";

/**
 * Hardware profiles collection (owner data — Priority-1 Turso integration
 * surface). Every handler is behind the owner guard and therefore returns
 * 401 until the auth milestone connects a real authentication provider.
 */

/** GET /api/hardware-profiles — list all hardware profiles. */
export async function GET() {
  const denial = await requireOwner();
  if (denial) return denial;

  try {
    const items = await listHardwareProfiles(getDatabase());
    return NextResponse.json({ items });
  } catch (error) {
    console.error(
      "[api/hardware-profiles] list failed:",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
}

/**
 * POST /api/hardware-profiles — create a hardware profile from validated JSON.
 *
 * Attribution is decided server-side: the stored `createdBy` always comes
 * from the authenticated Owner's verified identity (the authorization
 * decision below), never from the request body. Client-supplied `createdBy`
 * is ignored outright — it can influence neither validation nor persistence.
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

  /* parseCreatePayload does not accept `createdBy` from the payload; the
   * database input is assigned the decision's verified userId here. */
  const parsed = parseCreatePayload(body);
  if (!parsed.ok) {
    return NextResponse.json(
      { error: "validation_failed", message: parsed.error },
      { status: 400 },
    );
  }

  try {
    const item = await createHardwareProfile(getDatabase(), {
      ...parsed.value,
      createdBy: decision.userId,
    });
    return NextResponse.json({ item }, { status: 201 });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return NextResponse.json(
        { error: "profile_name_version_conflict" },
        { status: 409 },
      );
    }
    console.error(
      "[api/hardware-profiles] create failed:",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
}
