import { NextResponse } from "next/server";

import { getDatabase } from "@/db";
import { listAdminAuditLogs, parseAuditQuery } from "@/db/queries/admin-management";
import { requirePanelPermission } from "@/lib/api-owner-guard";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin-audit — the immutable admin audit trail (Admin Phase 2).
 *
 * Access model: the Owner always passes; an `admin` passes only with the
 * `auditLogs.view` permission (requirePanelPermission re-reads the grant
 * from the database on every request). Everyone else is rejected with the
 * standard fail-closed 401/403 contract.
 *
 * Filters: ?userId= (per-account history), ?action= (exact audit action),
 * ?limit= (1..200, default 50). Rows are returned newest first.
 */
export async function GET(request: Request) {
  const denial = await requirePanelPermission("auditLogs.view");
  if (denial) return denial;

  const url = new URL(request.url);
  const parsed = parseAuditQuery({
    userId: url.searchParams.get("userId"),
    action: url.searchParams.get("action"),
    limit: url.searchParams.get("limit"),
  });
  if (!parsed.ok) {
    return NextResponse.json(
      { error: "validation_failed", message: parsed.error },
      { status: 400 },
    );
  }

  try {
    const items = await listAdminAuditLogs(getDatabase(), parsed.value);
    return NextResponse.json({ items });
  } catch (error) {
    console.error(
      "[api/admin-audit] list failed:",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
}
