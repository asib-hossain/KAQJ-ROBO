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

Every precondition above is enforced **twice**: once by the classification
battery (which produces the friendly refusal reasons and the audit rows) and
again **inside the promotion transaction** on a freshly read row, with all
conditions re-encoded in the final `UPDATE … WHERE` clause. A concurrent
profile update, suspension, role change or deletion between "validated" and
"promoted" can never slip through — the database engine itself refuses the
write (race-condition tests cover exactly this window).

Every secret-authenticated attempt — success **and** refusal — is recorded
in the immutable `admin_audit_logs` trail (`owner_bootstrap_completed` /
`owner_bootstrap_refused`). Unauthenticated probes get a uniform 401, are
rate-limited (5 attempts / 15 min per IP, checked before the secret), and
write nothing.

## 3. Configuration

Set all three variables in the **Vercel dashboard** (Project → Settings →
Environment Variables → Production), then redeploy so the serverless
functions pick them up:

```
OWNER_EMAIL=asibhossain77@gmail.com
OWNER_PHONE=01929143911            # must equal the account's stored phone
OWNER_BOOTSTRAP_SECRET=<generated below>
```

- `OWNER_EMAIL` — the registered account's email (trim + lowercase applied).
- `OWNER_PHONE` — the account's **stored** phone; open the dashboard profile
  and copy the exact value (any supported spelling normalizes to it).
- `OWNER_BOOTSTRAP_SECRET` — generate it locally and paste it into the
  Vercel dashboard and your password manager:

  ```bash
  openssl rand -base64 32
  ```

  (The command itself contains no secret; only its **output** is the secret.
  Minimum 32 chars; obviously weak values are rejected at startup.)

### Secret handling rules (non-negotiable)

- **Never type or paste the secret into a shell command line.** Anything
  typed after the prompt is stored in shell history (`~/.bash_history`,
  `~/.zsh_history`) — forever, often unencrypted.
- **Never `export OWNER_BOOTSTRAP_SECRET=…`** for the same reason.
- **Never `echo` the secret, never pass it via `-d`/URL/query, never commit
  it** to the repo, an `.env` file, a ticket, a chat message or a screenshot.
- If the secret ever lands in shell history, a log, or anywhere else it was
  not meant to be: **treat it as compromised** — set a new value in the
  Vercel dashboard and redeploy before running the bootstrap call.

While the configuration is unset or invalid, `POST /api/owner-bootstrap`
answers a uniform `404 not_found` — the endpoint effectively does not exist.

## 4. One-time execution

Make sure the account is ready first: registered through the public form,
phone updated to the real value, email verified through the OTP mail. Then
run the call **without the secret ever appearing on a command line**:

```bash
# 1. Paste the secret when prompted (read -s = silent, NOT saved to history,
#    NOT visible in `ps` — it stays in a shell variable only).
IFS= read -rs -p "Paste OWNER_BOOTSTRAP_SECRET: " secret; printf '\n'

# 2. Write the header to a temporary file (0600). The here-document is
#    expanded inside the shell (never an argument), so the secret appears
#    in neither shell history nor the process list.
umask 077
cat > "${TMPDIR:-/tmp}/ob-header.txt" <<EOF
x-owner-bootstrap-secret: $secret
EOF

# 3. One-time call — curl reads the header from the 0600 file.
curl -X POST https://kaqj-robo.vercel.app/api/owner-bootstrap \
  -H @"${TMPDIR:-/tmp}/ob-header.txt"

# 4. Destroy every copy immediately.
rm -f "${TMPDIR:-/tmp}/ob-header.txt" && unset secret
```

No step above contains the secret as literal text, so shell history stays
clean and `ps` never shows it. (Equivalently, `curl -H @/dev/stdin` fed by
the same here-document avoids the temp file on Linux/macOS.)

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
- **Race conditions (TOCTOU)**: all preconditions are re-validated inside
  the promotion transaction (BEGIN IMMEDIATE) and re-encoded in the
  `UPDATE … WHERE` clause, so a concurrent profile update, suspension or
  role change cannot be bypassed.
- **Rate-limit keying**: only platform-set headers (`x-vercel-forwarded-for`,
  then `x-real-ip`) are trusted for the client IP. `x-forwarded-for` is
  never read, so a spoofed value cannot rotate the rate-limit key; off
  Vercel every caller shares one bounded "unknown" bucket (fail-closed).
  The limiter itself is a single atomic upsert — concurrent requests can
  neither lose an increment nor collide on the unique key.
