# M1 — Authentication Foundation (Better Auth + Turso/Drizzle)

M1 implements the authentication foundation approved in the A1 plan and the
Owner's 2026-12-20 authorization (decisions D1–D8). This document covers
setup, credentials, Google OAuth configuration, owner provisioning, testing
and what remains for later milestones.

**Scope of M1** (reconciled with the approved A1 plan): the plan's M1 (schema
migration) **and** M2 (auth core), plus the foundation slices the Owner's
authorization lists explicitly — auth pages, protected-route foundations,
Google OAuth configuration (gated per D7), password-reset flows and the
Brevo email service. Later-milestone work is listed in "What M2 and later
milestones still owe".

---

## 1. What M1 delivers

| Area | Status |
| --- | --- |
| Additive schema: 5 columns on `users`, 4 new tables (`sessions`, `accounts`, `verifications`, `rate_limits`), unique phone index | Implemented (migration `drizzle/0001_*.sql`, verified on scratch) |
| Better Auth server (email/password, sessions, roles, rate limiting, CSRF/origin checks) | Implemented (`lib/auth.ts`) |
| Email verification required for email/password sign-up (D4) | Implemented |
| Google OAuth gated by `ENABLE_GOOGLE_OAUTH` (D7), verified-email-only acceptance (D4) | Implemented (activation requires Owner OAuth setup below) |
| Admin plugin with custom `owner` role + independent server-side guard (D5) | Implemented |
| Registration: name + email + phone + password + confirmation, server-validated, normalized uniqueness (Section 3) | Implemented |
| Google first-time profile completion (mandatory phone) (Section 4) | Implemented |
| Forgot/reset password, single-use expiring tokens, session revocation on reset (Section 5) | Implemented |
| Brevo SMTP-relay transactional email service + bilingual templates (D2, Section 8) | Implemented (`nodemailer` over STARTTLS, port 587) |
| Email verification: **6-digit OTP only** (email-link verification temporarily disabled per Owner policy), verification page (`/[locale]/verify-email`) with resend cooldown | Implemented (better-auth `email-otp` plugin; codes stored hashed in the existing `verifications` table — no new tables) |
| Registration hands off directly to the OTP page (`/register` → `/verify-email?email=…`); unverified login with the correct password delivers a fresh code, creates **no session**, and routes to the OTP page with the required bilingual notice (`emailVerification.sendOnSignIn`) | Implemented |
| Professional bilingual greetings (`প্রিয় <name>,` / `Hello <name>,` with `প্রিয় ব্যবহারকারী,` / `Hello,` fallback) | Implemented across all templates |
| Bilingual auth pages (`/[locale]/login`, `/register`, `/forgot-password`, `/reset-password`, `/complete-profile`) | Implemented |
| Dashboard + admin gating (fail-closed, server-side) | Implemented |
| Owner provisioning path (out-of-band only, D3) | Implemented (`scripts/provision-owner.mjs` + SQL alternative) |
| Automated tests (unit + integration against scratch DB) | Implemented (107 tests) |
| Customer data endpoints scoped per customer (plan M4) | **Not in M1** — see below |
| Admin workspace features, order emails wiring, email-change UI | **Not in M1** — see below |

## 2. Environment variables (D1)

All variables are **server-side only** — none carries a `NEXT_PUBLIC_`
prefix, none is committed (`.env*` is gitignored except `.env.example`).
Placeholders live in `.env.example`; real values go into `.env.local`
locally and Vercel project environment variables per environment.

| Variable | Purpose | Environments |
| --- | --- | --- |
| `DATABASE_URL` | Turso/LibSQL URL (existing) | Dev, Preview, Production (separate DBs recommended) |
| `DATABASE_AUTH_TOKEN` | Turso auth token (existing) | same |
| `BETTER_AUTH_SECRET` | Signs sessions/tokens — `openssl rand -base64 32`; **distinct per environment** | per environment |
| `BETTER_AUTH_URL` | Base URL (`http://localhost:3000`, production URL; previews can omit — `VERCEL_URL` is picked up) | per environment |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | OAuth client credentials (Section 4) | Production (+ dev client locally) |
| `ENABLE_GOOGLE_OAUTH` | `true` only where Google login should work (D7) | Production only |
| `SMTP_HOST` | Brevo SMTP relay host (`smtp-relay.brevo.com`) | per environment |
| `SMTP_PORT` | Relay port — `587` with STARTTLS (465 = implicit TLS if ever needed) | per environment |
| `SMTP_USER` | Brevo SMTP relay login (Brevo → SMTP & API → SMTP tab) | per environment |
| `SMTP_PASSWORD` | Brevo SMTP relay key/password — server-side only, never logged | per environment |
| `BREVO_SENDER_EMAIL` / `BREVO_SENDER_NAME` | Verified Brevo sender identity (`asib.contact.bd@gmail.com` / `KAQJ ROBO`) | per environment |

Rotation notes: a leaked `BETTER_AUTH_SECRET` is rotated with the plural
`BETTER_AUTH_SECRETS` (keeps old sessions valid). Never paste secrets into
chat, issues or the PR.

## 3. Owner setup steps (nothing below is automated by the app)

### 3.1 Local development

```bash
cp .env.example .env.local       # then fill in real values (600 perms, gitignored)
npm install
npm run db:migrate               # applies 0000 + 0001 to DATABASE_URL
npm run dev                      # http://localhost:3000
```

For a throwaway local database use `DATABASE_URL=file:local-dev.db` (no
token needed). `npm run db:ping` verifies connectivity without printing
credentials.

### 3.2 Google Cloud OAuth (production, D7)

1. Create/select a Google Cloud project for KAQJ ROBO.
2. OAuth consent screen: External, scopes `openid`, `email`, `profile`.
3. Create **Web application** OAuth client(s). Recommended separation:
   `kaqj-robo-prod` (production) and `kaqj-robo-dev` (localhost).
4. Register exactly these URIs:

| Environment | Authorized JavaScript origin | Authorized redirect URI |
| --- | --- | --- |
| Production | `https://kaqj-robo.vercel.app` | `https://kaqj-robo.vercel.app/api/auth/callback/google` |
| Local dev | `http://localhost:3000` | `http://localhost:3000/api/auth/callback/google` |
| Preview | **not registered** (D7: previews run email/password only) | — |

5. Copy the client ID/secret into the **Production** Vercel environment (and
   the dev client into Development), set `ENABLE_GOOGLE_OAUTH=true` in
   Production only.

### 3.3 Brevo transactional email (D2)

The app sends transactional mail through the **Brevo SMTP relay** with
STARTTLS on port 587 (nodemailer; TLS is mandatory — the client refuses to
authenticate or send without the upgrade).

1. Brevo → **SMTP & API** → SMTP tab: copy the relay host
   (`smtp-relay.brevo.com`), port `587`, the SMTP **login** and the SMTP
   **key** (password).
2. Verify a sender identity (the project uses the owner-verified
   `asib.contact.bd@gmail.com`).
3. Store `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`,
   `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME` per environment. The login/key
   never leave server-side environment variables and are never logged;
   templates are bilingual (bn first); a failed delivery is returned as a
   failure (never silent success) and is logged without keys, tokens or
   recipient addresses.

### 3.4 Vercel environment separation (D1)

- Production, Preview and Development each hold their **own**
  `BETTER_AUTH_SECRET` (+ Google/Brevo credentials as applicable).
- Previews: leave `ENABLE_GOOGLE_OAUTH` unset — the Google button renders
  but the flow refuses to start, per D7.
- Production migration (separate owner approval required, plan §11): take a
  Turso backup → `npm run db:migrate` with production credentials → run the
  verification queries (`scripts/verify-m1-migration.mjs` against a scratch
  first; `PRAGMA table_info(users)` + `sqlite_master` checks on production)
  → deploy.

### 3.5 Owner provisioning (D3) — the ONLY promotion path

1. Register through the public form (`/en/register`) — the account is
   created with role `customer` (server hook + database CHECK constraint).
2. Verify the email via the code we email (OTP-only policy).
3. Promote out-of-band, from a machine holding the Turso credentials:

```bash
OWNER_EMAIL=owner@example.com node scripts/provision-owner.mjs --confirm
```

The script refuses to act when the account does not exist, when the email is
unverified, or without `--confirm`; it prints masked emails only.
Alternatively, a one-line SQL statement via the Turso CLI
(`UPDATE users SET role = 'owner' WHERE email = '<owner email>';`) achieves
the same — interactive, never committed to any file.

### 3.6 Session revocation (D8)

Sessions live in the `sessions` table. Revocation options:

- Customer sign-out deletes the row (server-side, not just the cookie).
- Password reset revokes **all** of the user's sessions
  (`revokeSessionsOnPasswordReset`).
- The owner can revoke any session through the admin plugin's server API:
  `POST /api/auth/admin/revoke-user-session` with `{ userId, sessionToken }`
  (and `list-user-sessions` to enumerate). These endpoints are guarded by
  the admin plugin's owner-role check **and** independently by
  `lib/api-owner-guard.ts`. A small admin UI can come later; the secure
  mechanism exists from M1.

## 4. Registration and account model (Owner Section 3)

- Required fields: full name, email, phone, password, confirmation — all
  validated server-side in the Better Auth before-hook
  (`lib/auth/validation.ts`); the client mirror is UX only.
- Emails lowercased; phones normalized (`lib/auth/normalize.ts`: BD local
  `01XXXXXXXXX` → `+880XXXXXXXXX`, separators stripped, `00` → `+`).
- Uniqueness: email (existing unique index) and phone (new
  `users_phone_unique` index). Duplicate email returns Better Auth's uniform
  enumeration-safe response; duplicate phone returns the generic
  `registration_failed` error. The unique-phone requirement is the Owner's
  2026-12-20 decision (Section 3 rule 3), revising the plan's earlier
  "phone non-unique" stance — the enumeration trade-off is accepted.
- Public registration always stores `role = customer`: the request can never
  set a role (provider rejects unknown user fields), the admin plugin
  default-role hook writes `customer`, and the database CHECK constraint
  (`users_role_check`) backstops everything.
- `users.password_hash` stays reserved-but-unused (D6): Better Auth stores
  the scrypt hash in `accounts.password` (`providerId = 'credential'`).

## 5. Security summary (Section 9)

| Requirement | Mechanism |
| --- | --- |
| Password hashing | scrypt (provider default, native crypto); hash only in `accounts.password` |
| Session security | Server-side sessions, 7-day expiry, refreshed at most daily (D8); revocable rows |
| Cookies | HttpOnly, Secure (HTTPS deployments), SameSite Lax, `kaqj-robo` prefix |
| CSRF / origin | Origin checked against `trustedOrigins` on state-changing routes + SameSite Lax |
| Rate limiting / brute force | Database-backed limiter: 3/10 s on sign-in/up/credential changes, 3/60 s on reset/verification requests (verified by tests) |
| OAuth callback validation | Provider state + `trustedOrigins` + Google-side URI registration |
| Enumeration protection | Uniform duplicate-email response (timing-blunted), generic duplicate-phone error, uniform forgot-password response |
| Server-side authorization | `resolveOwnerDecision()` re-reads role from DB per request; admin APIs double-gated |
| Customer isolation | Data scoping is plan-M4 (see below); no customer data endpoints ship in M1 |
| Owner-only access | Fail-closed admin page guard + `requireOwner()` API guard (401/403 contract unchanged for route files) |
| Privilege escalation | Rejected role fields + forced `customer` default + DB CHECK + out-of-band-only promotion |
| Safe errors / logs | Generic client errors; server logs carry no secrets, no keys, no recipient addresses |

## 6. Testing

```bash
npm test          # 107 unit + integration tests
npm run build     # production build (type-checks everything)
npm run lint      # 1 pre-existing error, tracked below
node scripts/verify-m1-migration.mjs   # scratch migration acceptance gate
npm run db:ping   # connectivity (masks remote URLs)
```

Integration tests run the **real** Better Auth server API against a scratch
file database built from the committed migrations. The transactional email
module is mocked in-process, so verification codes and reset links are
asserted without any SMTP connection, credentials or network access. Google
end-to-end (T05) and Preview/Production configuration (T16) require the Owner
setup in Sections 3.2–3.4 and are documented as manual steps; the Google
provider configuration itself is covered by
`tests/integration/google-oauth-config.test.ts`.

**Pre-existing lint issue (not fixed, per instruction):**
`components/portal/admin-workspace.tsx:106` —
`react-hooks/set-state-in-effect` exists on `main @ cdec621f` and is left
untouched. All files added or modified by M1 lint clean.

## 7. What M2 and later milestones still owe

- **Customer data endpoints (plan M4)**: pairings/orders read paths scoped
  by `session.user.id` with not-found semantics for cross-customer reads
  (T09/T10). The auth foundation exposes `session.user.id` for this.
- **Admin workspace UI**: session management screens, user list, ban
  controls on top of the existing admin plugin APIs (plan M5 remainder).
- **Email change UI**: the server flow is enabled (`user.changeEmail`),
  verified with a link to the new address; an account-settings page is a
  later milestone.
- **Order emails**: templates exist as documented stubs; wire into the
  order flow when order processing ships.
- **Rate-limit tuning** if Vercel analytics warrant stricter windows.
- **Email preference / per-user locale** if templates should follow the
  visitor's language instead of the bilingual layout.

## 8. Known limitations

1. **Unique phone vs enumeration** — probing registration with candidate
   phones can distinguish taken phones (generic error) from free ones, an
   inherent consequence of the Owner's unique-phone requirement; wording
   never reveals *which* field collided for email (uniform response covers
   the common case).
2. **OAuth + mailbox-control verification** — a Google account with an
   unverified email is blocked at sign-in (provider
   `requireEmailVerification`), but the user could request our own
   verification email and prove mailbox control with the 6-digit code,
   thereby passing a later Google sign-in. Mailbox control implies the same
   person, so the residual risk is accepted; strict Google-claim-only
   gating would require suppressing `/send-verification-email` for
   OAuth-only accounts (candidate for M2 review).
3. **Rate limiting on serverless** — the limiter is database-backed, so it
   is correct across instances, but the special rules use the client IP
   forwarded by the platform; heavily proxied traffic may need
   `advanced.ipAddress` tuning later.
4. **Google button on previews** — visible but refused when
   `ENABLE_GOOGLE_OAUTH` is unset (D7 wording: email/password only on
   previews).
5. **Session freshness** — sensitive operations use the provider's default
   fresh-session window; tightening it is a one-line change if desired.
6. **SMTP egress on serverless** — the transport opens an outbound TCP
   connection to `smtp-relay.brevo.com:587` from Vercel serverless functions
   (allowed today; port 25 is the blocked one). If platform egress ever
   changes, Brevo's HTTPS API (`api.brevo.com/v3/smtp/email` with an API
   key) is the documented alternative transport; it is intentionally not
   implemented until needed.
7. **Email-change flow is API-only** — `user.changeEmail` is enabled and the
   dedicated change-email template is sent (token-payload detection), but no
   account-settings UI ships in M1 (planned for a later milestone).
8. **Verification-code window and rotation** — the 6-digit code expires
   after 3600s (60 minutes; email-otp plugin `expiresIn`, consistent with
   the former link window), so a user who misses the window simply requests
   a new email. Codes are stored as
   `HMAC-SHA256(BETTER_AUTH_SECRET, "kaqj-robo:email-verification-otp:" + code)`;
   rotating the secret therefore invalidates any still-pending codes (users
   request a fresh email — no other state depends on the old value). 3 wrong
   entries lock a code (`TOO_MANY_ATTEMPTS`), and resend/verify endpoints
   keep the database-backed 3-per-60s IP limits; a full resend+verify
   brute-force budget is far below the 10^6 code space. Unverified-login
   code delivery rides the sign-in endpoint's 3-per-10s database limit, so
   repeated login attempts cannot spam unlimited email sends.
9. **Resend paths are all OTP-only** — the verification page resends through
   the email-otp plugin's own `/email-otp/send-verification-otp` endpoint
   (3/60s, fresh code invalidates the previous one, personal greeting
   resolved from the users table); the core `/send-verification-email`
   endpoint remains available as an alternate path and renders the same
   code-only registration email. Neither path ever renders a link.
10. **Email-link verification is temporarily disabled (Owner policy)** — the
   registration email renders only the 6-digit code; better-auth signs the
   link token as an in-memory JWT (`createEmailVerificationToken` persists
   nothing), so with the URL unrendered no token is ever delivered, stored
   or logged, and the core `/verify-email` token endpoint stays defensive
   but unreachable in practice. Password-reset and email-change emails keep
   their delivered links. Restoring the link later means rendering the URL
   in `registration_verification` again and dropping `sendOnSignIn` — no
   schema or plugin changes involved.
