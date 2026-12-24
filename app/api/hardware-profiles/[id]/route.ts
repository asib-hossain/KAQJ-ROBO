import { NextResponse } from "next/server";

import { getDatabase } from "@/db";
import {
  deleteHardwareProfile,
  getHardwareProfile,
  isUniqueConstraintError,
  parseUpdatePayload,
  updateHardwareProfile,
} from "@/db/queries/hardware-profiles";
import { requirePanelPermission } from "@/lib/api-owner-guard";

export const dynamic = "force-dynamic";

/**
 * Single hardware profile (Admin Panel data). Authorization (Admin Phase
 * 2): the Owner passes unconditionally; an `admin` passes only with the
 * matching panel permission (view / edit / delete) re-read from
 * admin_permissions on every request; every other caller receives the same
 * fail-closed 401/403 contract as before.
 */

type RouteContext = { params: Promise<{ id: string }> };

function notFoundResponse(): NextResponse {
  return NextResponse.json({ error: "profile_not_found" }, { status: 404 });
}

/** GET /api/hardware-profiles/[id] — fetch one profile by id. */
export async function GET(_request: Request, context: RouteContext) {
  const denial = await requirePanelPermission("hardwareProfiles.view");
  if (denial) return denial;

  const { id } = await context.params;

  try {
    const item = await getHardwareProfile(getDatabase(), id);
    return item ? NextResponse.json({ item }) : notFoundResponse();
  } catch (error) {
    console.error(
      "[api/hardware-profiles/[id]] get failed:",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
}

/** PATCH /api/hardware-profiles/[id] — partially update a profile. */
export async function PATCH(request: Request, context: RouteContext) {
  const denial = await requirePanelPermission("hardwareProfiles.edit");
  if (denial) return denial;

  const { id } = await context.params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const parsed = parseUpdatePayload(body);
  if (!parsed.ok) {
    return NextResponse.json(
      { error: "validation_failed", message: parsed.error },
      { status: 400 },
    );
  }

  try {
    const item = await updateHardwareProfile(getDatabase(), id, parsed.value);
    return item ? NextResponse.json({ item }) : notFoundResponse();
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return NextResponse.json(
        { error: "profile_name_version_conflict" },
        { status: 409 },
      );
    }
    console.error(
      "[api/hardware-profiles/[id]] update failed:",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
}

/** DELETE /api/hardware-profiles/[id] — remove a profile. */
export async function DELETE(_request: Request, context: RouteContext) {
  const denial = await requirePanelPermission("hardwareProfiles.delete");
  if (denial) return denial;

  const { id } = await context.params;

  try {
    const deleted = await deleteHardwareProfile(getDatabase(), id);
    return deleted
      ? NextResponse.json({ deleted: true })
      : notFoundResponse();
  } catch (error) {
    console.error(
      "[api/hardware-profiles/[id]] delete failed:",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
}
