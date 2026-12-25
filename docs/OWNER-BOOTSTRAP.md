# ENV-based Owner Bootstrap (one-time primary-owner provisioning)

Status: implemented on `feature/env-owner-bootstrap` (PR pending Owner review).
No migration is required — the mechanism uses only existing tables
(`users`, `admin_audit_logs`, `site_settings`, `rate_limits`).

## 1. Purpose

Lets the Owner provision the primary `owner` account **from the deployed
server itself**, so the Turso credentials never have to be supplied to a
local script. It reuses the exact safeguards of the existing out-of-band
mechanism (`scripts/provision-owner.mjs`) — it is the same promotion, armed
by server-side environment variables instead of local DB credentials.

This is **not** a public Owner registration endpoint: the route creates no
accounts and accepts no identity fields. It only ever acts on the one
account named by server-side env vars, and only when every precondition
below holds.

## 2. Preconditions (all enforced server-side, fail-closed)

| # | Requirement | Enforced by |
|---|---|---|
| 1 | An account already exists whose email AND phone match `OWNER_EMAIL` / `OWNER_PHONE` | Query layer step 2 + 4 (phone compared in canonical E.164 form via the shared `normalizePhone()`, so `01929143911` and `+8801929143911` are the same number) |
| 2 | Email verification completed | Query layer step 5 (`users.email_verified`) — the OTP flow is the gate and is never bypassed |
| 3 | Current role is `customer` | Query layer step 3 (+ `AND role = 'customer'` in the UPDATE itself) |
| 4 | Account not actively suspended | Query layer step 6 (same rule as Admin Management) |
| 5 | No *different* owner exists | Query layer step 7 — provisions the PRIMARY owner only |
| 6 | Strong one-time secret presented | `x-owner-bootstrap-secret` header, constant-time compared against `OWNER_BOOTSTRAP_SECRET` (≥ 32 chars, weak values rejected at config time) |

Every secret-authenticated attempt — success **and** refusal — is recorded
in the immutable `admin_audit_logs` trail (`owner_bootstrap_completed` /
`owner_bootstrap_refused`). Unauthenticated probes get a uniform 401, are
rate-limited (5 attempts / 15 min per IP, checked before the secret), and
write nothing.

## 3. Configuration

Set all three variables in the Vercel project environment (Production), then
redeploy so the serverless functions pick them up:

```
OWNER_EMAIL=asibhossain77@gmail.com
OWNER_PHONE=01929143911            # must equal the account's stored phone
OWNER_BOOTSTRAP_SECRET=<openssl rand -base64 32>
```

- `OWNER_EMAIL` — the registered account's email (trim + lowercase applied).
- `OWNER_PHONE` — the account's **stored** phone; open the dashboard profile
  and copy the exact value (any supported spelling normalizes to it).
- `OWNER_BOOTSTRAP_SECRET` — generate locally with `openssl rand -base64 32`
  (minimum 32 chars; obviously weak values are rejected at startup).

While the configuration is unset or invalid, `POST /api/owner-bootstrap`
answers a uniform `404 not_found` — the endpoint effectively does not exist.

## 4. One-time execution

Make sure the account is ready first: registered through the public form,
phone updated to the real value, email verified through the OTP mail. Then:

```bash
OWNER_BOOTSTRAP_SECRET='...'   # in the shell environment, not in history
curl -X POST https://kaqj-robo.vercel.app/api/owner-bootstrap \
  -H "x-owner-bootstrap-secret: $OWNER_BOOTSTRAP_SECRET"
```

Response codes:

| Response | Meaning |
|---|---|
| `200 {"status":"promoted","role":"owner","email":"as****@gmail.com"}` | Promotion applied; disable flag written; audit row `owner_bootstrap_completed` |
| `200 {"status":"already_owner","disabled":true}` | The configured account is already the owner (idempotent no-op; heals a lost flag) |
| `409 {"error":"bootstrap_disabled"}` | Bootstrap already completed once — permanently disabled, even with the correct secret |
| `404 {"error":"account_not_found"}` | No account matches `OWNER_EMAIL` (audited as a refusal) |
| `409 {"error":"phone_mismatch"}` | Stored phone ≠ `OWNER_PHONE` (audited) |
| `409 {"error":"email_not_verified"}` | OTP verification pending (audited) |
| `409 {"error":"target_suspended"}` | Account banned (audited) |
| `409 {"error":"target_not_customer"}` | Role is not `customer` (audited) |
| `409 {"error":"owner_already_exists"}` | A different owner exists (audited) |
| `401 {"error":"invalid_bootstrap_secret"}` | Wrong or missing header (not audited; rate-limited) |
| `429 {"error":"rate_limited"}` | More than 5 attempts in 15 min from one IP |

## 5. After success — verification and teardown

1. **Role persisted:** sign in as the account; the Owner-only Admin Panel
   (Dashboard, user management, audit log, …) unlocks. Access is re-read
   from the database on every request (`requireOwner()`), so no session or
   cache needs clearing.
2. **Audit trail:** Admin Panel → Audit log shows
   `owner_bootstrap_completed` with the from/to role snapshot.
3. **Disable flag:** `site_settings` now holds
   `owner_bootstrap_completed_at`. While it exists, bootstrap can never run
   again — even if the env vars stay set, and even if the owner role is
   later changed by other means.
4. **Teardown (recommended, defense in depth):** remove all three
   `OWNER_*` variables from the Vercel environment and redeploy. The
   endpoint then answers 404 again. Never commit the secret anywhere.

## 6. Relationship to `scripts/provision-owner.mjs`

Both paths perform the same promotion with the same safeguards and remain
interchangeable:

| | `scripts/provision-owner.mjs` | ENV-based bootstrap (this doc) |
|---|---|---|
| Where it runs | A machine holding the Turso credentials | The deployed server (credentials stay in Vercel) |
| Authorization | Possession of DB credentials | Possession of the one-time bootstrap secret |
| Identity source | `OWNER_EMAIL` env var of the script | `OWNER_EMAIL` / `OWNER_PHONE` server env |
| Preconditions | exists, verified, customer | exists + phone match, verified, customer, not suspended, no other owner |
| Write | `UPDATE users SET role='owner' … WHERE id = ? AND role = 'customer'` | identical (plus disable flag) |
| Audit | prints masked email only | immutable `admin_audit_logs` rows |
| Idempotency | already-owner no-op | already-owner no-op + permanent disable flag |

The script itself is unchanged.

## 7. Security notes

- No Gmail or account passwords are requested, accepted or stored anywhere
  in this flow; the secret protects the endpoint, the OTP flow protects the
  email verification, and the preconditions protect the account.
- Turso credentials are never exposed: the promotion runs inside the
  serverless function using the server's own `DATABASE_URL` /
  `DATABASE_AUTH_TOKEN`.
- The bootstrap writes exactly one role column on exactly one row
  (`users.role` for the configured account) plus the audit row and the
  disable flag — no other record is created or modified.
- The `users_role_check` constraint and Better Auth's
  `defaultRole: "customer"` are untouched: public registration still can
  never create owner rows.
