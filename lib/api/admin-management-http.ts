import { NextResponse } from "next/server";

import type { AdminActionErrorCode } from "@/db/queries/admin-management";

/**
 * Admin Phase 2 — shared HTTP mapping for Admin Management domain errors.
 * Every state conflict is a 409 (the request was valid but the target is in
 * a state that forbids the operation); a missing target is a uniform 404.
 * Messages are UI-safe and never leak database details.
 */
const ERROR_STATUS: Record<AdminActionErrorCode, number> = {
  target_not_found: 404,
  target_not_customer: 409,
  already_admin: 409,
  cannot_modify_owner: 409,
  target_not_admin: 409,
  email_not_verified: 409,
  target_suspended: 409,
};

const ERROR_MESSAGE: Record<AdminActionErrorCode, string> = {
  target_not_found: "The requested account does not exist.",
  target_not_customer: "Only customer accounts can be promoted.",
  already_admin: "This account already has admin access.",
  cannot_modify_owner: "Owner accounts cannot be modified through Admin Management.",
  target_not_admin: "This operation applies to admin accounts only.",
  email_not_verified: "The account's email must be verified before it can be promoted.",
  target_suspended: "Suspended accounts cannot be promoted.",
};

export function adminActionErrorResponse(code: AdminActionErrorCode): NextResponse {
  return NextResponse.json(
    { error: code, message: ERROR_MESSAGE[code] },
    { status: ERROR_STATUS[code] },
  );
}
