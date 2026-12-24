/**
 * lib/api/admin-management.ts — client-side transport for the Owner's
 * Admin Management console (Admin Phase 2).
 *
 * Every contract below mirrors the real server implementation —
 * db/queries/admin-management.ts (validation + mutations) and
 * app/api/admin-management/* + app/api/admin-audit/route.ts. No field
 * names or response shapes are invented here.
 *
 * Endpoint contract (all bodies JSON):
 * - GET    /api/admin-management?search=&role= → 200 { items, counts }
 * - POST   /api/admin-management               → 201 { item } | 400 invalid_json /
 *                                                validation_failed | 404 target_not_found |
 *                                                409 already_admin / cannot_modify_owner /
 *                                                email_not_verified / target_suspended | 500
 * - GET    /api/admin-management/[id]          → 200 { item, activity } | 404
 * - PATCH  /api/admin-management/[id]          → 200 { item } | 400 | 404 | 409 target_not_admin / cannot_modify_owner
 * - POST   /api/admin-management/[id]/revoke   → 200 { item } | 404 | 409
 * - POST   /api/admin-management/[id]/suspend  → 200 { item } | 400 | 404 | 409
 * - POST   /api/admin-management/[id]/unsuspend → 200 { item } | 404 | 409
 * - GET    /api/admin-audit?userId=&action=&limit= → 200 { items } | 400 | 403
 *
 * Security invariants enforced by THIS client:
 * - The target user id and permission keys are the ONLY business inputs;
 *   actor identity is never sent — the server attributes every mutation to
 *   the authenticated Owner's session (audit rows cannot be spoofed).
 * - Permission keys are validated against the same catalog the server uses
 *   (lib/admin/permissions.ts) so invalid keys never reach the wire.
 * - Every request is independently authorized server-side; this module
 *   deliberately contains no client-side authorization logic.
 */

import {
  PANEL_PERMISSION_CATALOG,
  isPanelPermissionKey,
} from "@/lib/admin/permissions";

export const ADMIN_MANAGEMENT_API = "/api/admin-management";
export const ADMIN_AUDIT_API = "/api/admin-audit";

/** Role counts as returned by GET /api/admin-management. */
export type AdminRoleCounts = {
  owner: number;
  admin: number;
  customer: number;
};

/** One managed account as returned by the API (mirrors ManagedUserRecord). */
export type ManagedUserRecord = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: string;
  emailVerified: boolean;
  banned: boolean;
  banReason: string | null;
  createdAt: string;
  admin: {
    permissions: string[];
    grantedBy: string | null;
    grantedAt: string | null;
    updatedAt: string | null;
  } | null;
};

/** One immutable audit entry (mirrors AdminAuditRecord). */
export type AdminAuditRecord = {
  id: string;
  action: string;
  actorId: string | null;
  targetUserId: string | null;
  details: Record<string, unknown>;
  createdAt: string;
};

export type AdminActionErrorCode =
  | "network_error"
  | "invalid_response"
  | "http_error"
  | "authentication_required"
  | "forbidden"
  | "account_suspended"
  | "invalid_json"
  | "validation_failed"
  | "target_not_found"
  | "already_admin"
  | "cannot_modify_owner"
  | "target_not_admin"
  | "email_not_verified"
  | "target_suspended"
  | "internal_error";

/** Typed failure for every non-success path of this module. */
export class AdminManagementApiError extends Error {
  readonly code: AdminActionErrorCode;
  readonly status: number | null;
  /** Server-provided detail, when present (never secrets). */
  readonly detail: string | null;

  constructor(
    code: AdminActionErrorCode,
    message: string,
    options: { status?: number | null; detail?: string | null } = {},
  ) {
    super(message);
    this.name = "AdminManagementApiError";
    this.code = code;
    this.status = options.status ?? null;
    this.detail = options.detail ?? null;
  }
}

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const KNOWN_ERROR_CODES = new Set<AdminActionErrorCode>([
  "authentication_required",
  "forbidden",
  "account_suspended",
  "invalid_json",
  "validation_failed",
  "target_not_found",
  "already_admin",
  "cannot_modify_owner",
  "target_not_admin",
  "email_not_verified",
  "target_suspended",
  "internal_error",
]);

const SERVER_ERROR_MESSAGES: Record<string, string> = {
  target_not_found: "The requested account does not exist.",
  already_admin: "This account already has admin access.",
  cannot_modify_owner: "Owner accounts cannot be modified through Admin Management.",
  target_not_admin: "This operation applies to admin accounts only.",
  email_not_verified: "The account's email must be verified before it can be promoted.",
  target_suspended: "Suspended accounts cannot be promoted.",
};

function errorFromStatus(status: number, body: unknown): AdminManagementApiError {
  const record = isRecord(body) ? body : {};
  const rawCode = typeof record.error === "string" ? record.error : "";
  const detail = typeof record.message === "string" ? record.message : null;
  const fallback: AdminActionErrorCode =
    status === 401
      ? "authentication_required"
      : status === 403
        ? "forbidden"
        : status === 400
          ? "validation_failed"
          : status === 404
            ? "target_not_found"
            : status === 409
              ? "http_error"
              : status === 500
                ? "internal_error"
                : "http_error";
  const code = KNOWN_ERROR_CODES.has(rawCode as AdminActionErrorCode)
    ? (rawCode as AdminActionErrorCode)
    : fallback;
  const message =
    SERVER_ERROR_MESSAGES[rawCode] ??
    (code === "authentication_required"
      ? "Owner authentication is required."
      : code === "account_suspended"
        ? "This account is suspended."
        : code === "forbidden"
          ? "Owner permission is required."
          : code === "validation_failed"
            ? "The server rejected the request."
            : `Request failed (HTTP ${status}).`);
  return new AdminManagementApiError(code, message, { status, detail });
}

async function requestJson(path: string, init: RequestInit): Promise<UnknownRecord> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
    });
  } catch {
    throw new AdminManagementApiError(
      "network_error",
      "The request never reached the server.",
    );
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new AdminManagementApiError(
      "invalid_response",
      `The server returned a non-JSON response (HTTP ${response.status}).`,
      { status: response.status },
    );
  }

  if (!response.ok) {
    throw errorFromStatus(response.status, body);
  }
  if (!isRecord(body)) {
    throw new AdminManagementApiError(
      "invalid_response",
      "The server response was not a JSON object.",
      { status: response.status },
    );
  }
  return body;
}

function invalidResponse(): AdminManagementApiError {
  return new AdminManagementApiError(
    "invalid_response",
    "The server response did not match the Admin Management contract.",
  );
}

/** Defensive parse of a server record so malformed responses fail loudly. */
export function parseManagedUserRecord(value: unknown): ManagedUserRecord {
  if (!isRecord(value)) throw invalidResponse();

  const text = (field: unknown): string => {
    if (typeof field !== "string") throw invalidResponse();
    return field;
  };
  const optionalText = (field: unknown): string | null => {
    if (field !== null && typeof field !== "string") throw invalidResponse();
    return field;
  };
  const bool = (field: unknown): boolean => {
    if (typeof field !== "boolean") throw invalidResponse();
    return field;
  };

  let admin: ManagedUserRecord["admin"] = null;
  if (value.admin !== null && value.admin !== undefined) {
    if (!isRecord(value.admin)) throw invalidResponse();
    const permissions = value.admin.permissions;
    if (
      !Array.isArray(permissions) ||
      permissions.some((entry) => !isPanelPermissionKey(entry))
    ) {
      throw invalidResponse();
    }
    admin = {
      permissions: permissions as string[],
      grantedBy: optionalText(value.admin.grantedBy),
      grantedAt: optionalText(value.admin.grantedAt),
      updatedAt: optionalText(value.admin.updatedAt),
    };
  }

  return {
    id: text(value.id),
    name: text(value.name),
    email: text(value.email),
    phone: optionalText(value.phone),
    role: text(value.role),
    emailVerified: bool(value.emailVerified),
    banned: bool(value.banned),
    banReason: optionalText(value.banReason),
    createdAt: text(value.createdAt),
    admin,
  };
}

export function parseAdminAuditRecord(value: unknown): AdminAuditRecord {
  if (!isRecord(value)) throw invalidResponse();
  const details = value.details;
  if (!isRecord(details)) throw invalidResponse();
  return {
    id: typeof value.id === "string" ? value.id : throwInvalid(),
    action: typeof value.action === "string" ? value.action : throwInvalid(),
    actorId: value.actorId === null || typeof value.actorId === "string" ? value.actorId : throwInvalid(),
    targetUserId:
      value.targetUserId === null || typeof value.targetUserId === "string"
        ? value.targetUserId
        : throwInvalid(),
    details,
    createdAt: typeof value.createdAt === "string" ? value.createdAt : throwInvalid(),
  };
}

function throwInvalid(): never {
  throw invalidResponse();
}

/** GET /api/admin-management — search users + role counts (Owner console). */
export async function listManagedUsers(params: {
  search?: string;
  role?: "all" | "owner" | "admin" | "customer";
} = {}): Promise<{ items: ManagedUserRecord[]; counts: AdminRoleCounts }> {
  const search = new URLSearchParams();
  if (params.search !== undefined && params.search.trim().length > 0) {
    search.set("search", params.search.trim());
  }
  if (params.role !== undefined && params.role !== "all") {
    search.set("role", params.role);
  }
  const qs = search.toString();
  const body = await requestJson(`${ADMIN_MANAGEMENT_API}${qs ? `?${qs}` : ""}`, {
    method: "GET",
  });
  if (!Array.isArray(body.items) || !isRecord(body.counts)) throw invalidResponse();
  const counts = body.counts;
  return {
    items: body.items.map((entry) => parseManagedUserRecord(entry)),
    counts: {
      owner: typeof counts.owner === "number" ? counts.owner : throwInvalid(),
      admin: typeof counts.admin === "number" ? counts.admin : throwInvalid(),
      customer: typeof counts.customer === "number" ? counts.customer : throwInvalid(),
    },
  };
}

/** POST /api/admin-management — promote a verified customer (starts with NO permissions). */
export async function promoteCustomerToAdmin(userId: string): Promise<ManagedUserRecord> {
  const body = await requestJson(ADMIN_MANAGEMENT_API, {
    method: "POST",
    body: JSON.stringify({ userId }),
  });
  if (!("item" in body)) throw invalidResponse();
  return parseManagedUserRecord(body.item);
}

/** GET /api/admin-management/[id] — detail + recent audit activity. */
export async function getManagedUser(
  id: string,
): Promise<{ item: ManagedUserRecord; activity: AdminAuditRecord[] }> {
  const body = await requestJson(
    `${ADMIN_MANAGEMENT_API}/${encodeURIComponent(id)}`,
    { method: "GET" },
  );
  if (!("item" in body) || !Array.isArray(body.activity)) throw invalidResponse();
  return {
    item: parseManagedUserRecord(body.item),
    activity: body.activity.map((entry) => parseAdminAuditRecord(entry)),
  };
}

/**
 * PATCH /api/admin-management/[id] — replace an admin's permission set.
 * Keys are validated against the shared catalog BEFORE the request so the
 * wire can never carry an unknown permission.
 */
export async function updateAdminPermissions(
  id: string,
  permissions: string[],
): Promise<ManagedUserRecord> {
  for (const key of permissions) {
    if (!isPanelPermissionKey(key)) {
      throw new AdminManagementApiError(
        "validation_failed",
        `Unknown permission key: ${key}`,
      );
    }
  }
  if (new Set(permissions).size !== permissions.length) {
    throw new AdminManagementApiError(
      "validation_failed",
      "Duplicate permission keys are not allowed.",
    );
  }
  const body = await requestJson(
    `${ADMIN_MANAGEMENT_API}/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify({ permissions }) },
  );
  if (!("item" in body)) throw invalidResponse();
  return parseManagedUserRecord(body.item);
}

/** POST /api/admin-management/[id]/revoke — back to customer; permissions deleted. */
export async function revokeAdminAccess(id: string): Promise<ManagedUserRecord> {
  const body = await requestJson(
    `${ADMIN_MANAGEMENT_API}/${encodeURIComponent(id)}/revoke`,
    { method: "POST", body: JSON.stringify({}) },
  );
  if (!("item" in body)) throw invalidResponse();
  return parseManagedUserRecord(body.item);
}

/** POST /api/admin-management/[id]/suspend — ban + session revocation (audit recorded). */
export async function suspendAdminAccess(id: string, reason: string | null): Promise<ManagedUserRecord> {
  const body = await requestJson(
    `${ADMIN_MANAGEMENT_API}/${encodeURIComponent(id)}/suspend`,
    { method: "POST", body: JSON.stringify({ reason }) },
  );
  if (!("item" in body)) throw invalidResponse();
  return parseManagedUserRecord(body.item);
}

/** POST /api/admin-management/[id]/unsuspend — lift the suspension. */
export async function unsuspendAdminAccess(id: string): Promise<ManagedUserRecord> {
  const body = await requestJson(
    `${ADMIN_MANAGEMENT_API}/${encodeURIComponent(id)}/unsuspend`,
    { method: "POST", body: JSON.stringify({}) },
  );
  if (!("item" in body)) throw invalidResponse();
  return parseManagedUserRecord(body.item);
}

/** GET /api/admin-audit — immutable audit trail (Owner, or auditLogs.view). */
export async function listAdminAuditLogs(params: {
  userId?: string;
  action?: string;
  limit?: number;
} = {}): Promise<AdminAuditRecord[]> {
  const search = new URLSearchParams();
  if (params.userId !== undefined && params.userId.length > 0) {
    search.set("userId", params.userId);
  }
  if (params.action !== undefined && params.action.length > 0) {
    search.set("action", params.action);
  }
  if (params.limit !== undefined) {
    search.set("limit", String(params.limit));
  }
  const qs = search.toString();
  const body = await requestJson(`${ADMIN_AUDIT_API}${qs ? `?${qs}` : ""}`, {
    method: "GET",
  });
  if (!Array.isArray(body.items)) throw invalidResponse();
  return body.items.map((entry) => parseAdminAuditRecord(entry));
}

/** The catalog order used by the permission editor UI. */
export { PANEL_PERMISSION_CATALOG };
