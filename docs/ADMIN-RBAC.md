# Admin Phase 2 — Admin Management & Role-Based Access Control

Status: implemented on `feature/admin-management-rbac` (PR pending Owner review).
**Migration `0002_admin-rbac.sql` is NOT applied to production** — it ships in
this branch and is applied only after explicit Owner authorization.

## 1. Roles

| Role | Meaning | How it is granted |
|---|---|---|
| `customer` | Public registered user. Default for every provider-created row. | Public sign-up (Better Auth `defaultRole: "customer"`). |
| `admin` | Panel operator, limited by the permission set the Owner assigned. | ONLY through the Owner-only Admin Management API (`POST /api/admin-management`). |
| `owner` | Full platform authority. | Out-of-band provisioning: `scripts/provision-owner.mjs` (unchanged) or the one-time ENV-based Owner Bootstrap (`docs/OWNER-BOOTSTRAP.md`) — same safeguards, plus phone match and a write-once disable flag. |

Compatibility invariants:

- `users.role` keeps its database CHECK constraint, extended to
  `('customer', 'owner', 'admin')` (migration 0002 rebuilds the table; all
  rows are preserved by `INSERT ... SELECT`).
- Public registration still can never create `admin` or `owner` rows:
  `defaultRole: "customer"` + the role never being read from client input +
  the CHECK constraint backstop.
- The Better Auth admin plugin keeps `adminRoles: ["owner"]` — Better Auth's
  own admin endpoints (list-users, set-role, ban-user, remove-user, …) remain
  owner-only. The new `admin` role is registered in the plugin's `roles` map
  with `userAc` statements only, so it grants nothing there.

## 2. Permission model

`lib/admin/permissions.ts` defines the single catalog (flat
`"<module>.<action>"` keys, 19 entries):

| Module | Permissions |
|---|---|
| Dashboard | `view` |
| User Management | `view`, `manage` |
| Robot Models | `view`, `manage` |
| Hardware Profiles | `view`, `create`, `edit`, `delete` |
| OS Builder | `view`, `build`, `publish` |
| Brand Management | `view`, `edit` |
| Firmware Releases | `view`, `manage` |
| Audit Logs | `view` |
| Platform Settings | `view`, `manage` |

- Storage: `admin_permissions.permissions` — a JSON array of catalog keys.
- Writes are whitelisted against the catalog; unknown keys are rejected (400).
- Reads are defensive: a corrupt/tampered column degrades to `[]` (fail-closed).
- Stored lists are normalized to catalog order (deterministic values).
- The Owner never consults the catalog — full access is a property of the role.
- `hardwareProfiles.*`, `dashboard.view` and `auditLogs.view` are enforced
  server-side today; the remaining entries are reserved so grants survive
  future module releases without re-migration.

## 3. Server enforcement

- `lib/auth/authorize.ts` — new pure decision `resolvePanelAccess`
  (unit-tested) plus request-level `resolvePanelPermissionDecision(permission)`
  and `resolveWorkspaceViewer()`. Role, ban state AND the permission set are
  re-read from the database on EVERY request (fail-closed). The existing
  `resolveOwnerAccess` / `resolveOwnerDecision` / customer decision are
  unchanged.
- `lib/api-owner-guard.ts` — new `requirePanelPermission(permission)` with the
  exact same denial contract as `requireOwner()` (401 `authentication_required`,
  403 `forbidden`, 403 `account_suspended`). `requireOwner()` is unchanged.
- Hardware-profile routes are now permission-aware:
  - `GET /api/hardware-profiles` and `GET .../[id]` → `hardwareProfiles.view`
  - `POST /api/hardware-profiles` → `hardwareProfiles.create`
  - `PATCH .../[id]` → `hardwareProfiles.edit`
  - `DELETE .../[id]` → `hardwareProfiles.delete`
  Owners pass unconditionally; customers/unauthenticated callers receive the
  exact same responses as before.
- Admin Management APIs (`/api/admin-management*`) are strictly Owner-only.

## 4. Admin Management API (Owner-only)

| Endpoint | Purpose | Notable errors |
|---|---|---|
| `GET /api/admin-management?search=&role=` | Search users (email/name/id), role counts | 400 invalid filter |
| `POST /api/admin-management` | Promote a verified, non-banned customer (starts with `[]` permissions) | 404 `target_not_found`, 409 `already_admin` / `cannot_modify_owner` / `email_not_verified` / `target_suspended` |
| `GET /api/admin-management/[id]` | Detail + recent audit activity | 404 |
| `PATCH /api/admin-management/[id]` | Replace the permission set (whitelisted) | 400, 409 `target_not_admin` / `cannot_modify_owner` |
| `POST /api/admin-management/[id]/revoke` | Role → customer, permission row deleted | 409 |
| `POST /api/admin-management/[id]/suspend` | Ban + revoke all sessions (reason optional) | 409 |
| `POST /api/admin-management/[id]/unsuspend` | Lift the suspension | 409 |
| `GET /api/admin-audit?userId=&action=&limit=` | Immutable audit trail — Owner, or admin with `auditLogs.view` | 400, 403 |

Promotion actor, permission editor and revocation actor are always the
authenticated Owner from the server-side session decision — no identity field
is ever accepted from the client.

## 5. Immutable audit log

`admin_audit_logs` (migration 0002) is INSERT-only: no code path updates or
deletes it. Actions: `admin_promoted`, `admin_permissions_updated`,
`admin_revoked`, `admin_suspended`, `admin_unsuspended`,
`owner_bootstrap_completed`, `owner_bootstrap_refused` (the last two are
written only by the ENV-based Owner Bootstrap for secret-authenticated
attempts). Each row stores the
actor (`actor_id`, set null only if the actor row is ever deleted), the target,
and a JSON snapshot (`targetEmail`, `targetName`, `actorEmail`, role/permission
before-after, suspension reason) so entries stay self-describing. Every
mutation writes its audit row inside the same transaction as the change.

## 6. Last active Owner protection

- Admin Management mutations refuse `owner` targets outright
  (`cannot_modify_owner`) — owners are structurally unreachable there.
- A Better Auth `before` hook (lib/auth.ts) guards `/admin/set-role`,
  `/admin/ban-user` and `/admin/remove-user`: when the target is the only
  active owner (role owner, not banned-and-current), the request is denied
  with `last_active_owner_protected`. Granting `owner` remains an explicit
  Owner provisioning power (parity with the out-of-band script).
- The hook also enforces the promotion precondition on Better Auth's surface:
  `set-role → admin` requires a verified email (`target_email_not_verified`).
- The hook is purely additive: it only ever denies, and never touches the
  sign-in / OTP / session paths.

## 7. Email verification & bootstrap compatibility

- The Email OTP flow (6-digit code, peppered HMAC storage, OTP-only policy)
  is untouched. Promotion requires `users.email_verified = true`, so the
  existing verification system remains the gate.
- `scripts/provision-owner.mjs` (Owner Bootstrap) is unchanged. The
  ENV-based Owner Bootstrap (`POST /api/owner-bootstrap`,
  docs/OWNER-BOOTSTRAP.md) is an additional out-of-band path with the same
  safeguards: it accepts no identity fields (identity comes from server
  env), requires an existing verified `customer` account matching
  `OWNER_EMAIL` AND `OWNER_PHONE`, records secret-authenticated attempts in
  the audit trail, and disables itself after the first success via a
  `site_settings` flag. Unconfigured/invalid configuration answers a
  uniform 404; wrong secrets get a uniform 401 behind a DB-backed rate
  limit.
- Login/session configuration is unchanged apart from registering the `admin`
  role definition in the admin plugin's `roles` map (no behavioral change for
  `customer`/`owner`).

## 8. UI

- `Admin Panel → Admin management` (Owner-only nav section):
  searchable account table with role/verification/suspension badges,
  permission counts, promotion date + grantor, promote dialog (explicit
  "starts with NO permissions" warning), grouped permission editor,
  suspend (optional reason) / unsuspend / revoke confirmations, and a
  per-admin activity history reader. Bilingual (bn/en), consistent with the
  existing console design.
- `Audit log` section: the immutable trail with action filters (Owner, or
  admins with `auditLogs.view`).
- The admin page guard admits the Owner (full console) or an admin with at
  least one permission (nav and actions rendered only for granted
  capabilities; zero-permission admins get the 403 page). Rendering is never
  treated as security — every API enforces independently.

## 9. Tests

- `tests/unit/admin-permissions.test.ts` (17): catalog integrity, whitelist
  parsing, defensive reads, pure panel-access decisions.
- `tests/unit/owner-bootstrap.test.ts`: config parsing/validation, secret
  strength rules, constant-time comparison, output masking.
- `tests/integration/admin-management-api.test.ts` (15): the ten required
  security scenarios plus RBAC wiring, search/filters, audit access model,
  suspend/unsuspend round-trip and validation contracts — all through the
  real route handlers, real Better Auth sessions and the real scratch DB.
- `tests/integration/owner-bootstrap.test.ts`: the full bootstrap battery
  through the real route handler on a scratch DB — fail-closed config,
  rate limiting, secret gate, every precondition refusal (audited), the
  scoped promotion (single row changed), disable-flag idempotency and the
  no-other-owner guard.
- Pre-existing suites keep passing.

## 10. Deployment note

Apply `drizzle/0002_admin-rbac.sql` to production ONLY with explicit Owner
authorization (`npm run db:migrate` on a machine holding the Turso
credentials). The migration preserves all existing rows; it is additive apart
from the `users_role_check` rebuild. No other production changes are required.
