# Brand Naming Guide — OOFROBOT

This document is the brand reference for this repository (website & admin panel). The enforceable agent rules live in the root [`AGENTS.md`](../AGENTS.md); every AI coding agent must read `AGENTS.md` before working in this repository.

## 1. Official brand identity

| Item | Value |
| --- | --- |
| Official brand | `OOFROBOT` |
| Previous brand | `KAQJ ROBO` (retired; must not be used as the current public-facing brand) |
| Exact spelling | `OOFROBOT` — one word, no space, no hyphen |
| Forbidden variations | `OFFROBOT`, `OOF ROBOT`, `OofRobot`, `OOF-ROBOT`, etc. |
| Robot model names | `QUBI`, `ERA` — unchanged unless the Owner approves a rename |

## 2. Naming rules

### New products and robot models

- Robot model names are separate marks from the brand. Do not rename `QUBI` or any other robot model without explicit Owner approval.
- New product or model names require Owner approval before being introduced. An approved model is written as `OOFROBOT <Model>` only after the Owner approves that pattern.

### UI labels, documentation, and content

- Every new user-facing string — UI labels, page metadata, email templates, documentation, README content — must use `OOFROBOT` with the exact spelling.
- Bengali and all other locale content also uses `OOFROBOT`; the brand is never translated or transliterated.
- When editing an old file for any reason, replace `KAQJ ROBO` in public-facing brand contexts with `OOFROBOT` as part of that edit. Do not modify unrelated files just to replace historical references.

### Technical identifiers (preserve — no blind rename)

Never change these simply because they contain `KAQJ`; renaming one requires a separately reviewed, approved migration:

- Database table and column names; Drizzle migration history and migration filenames
- API routes and backward-compatibility paths
- Environment variable names and secrets
- Authentication, OTP, RBAC, Owner/Admin permission logic
- OAuth callback URLs and provider configuration
- GitHub Actions workflow identifiers
- Firmware compatibility identifiers, device IDs, hardware profile IDs
- Existing user records and audit history
- Package names and import paths
- Repository names (`OOFROBOT`, `OOFROBOT-MINI-OS`, legacy `kaqj-qubi`)
- Historical documentation describing previous versions

## 3. Brand migration status (updated 2026-12-26 — public branding migration)

The `lib/brand.ts` migration proposed by the brand-rules task was approved by the Owner and executed in the public branding migration:

- `lib/brand.ts` now exports `BRAND_NAME = "OOFROBOT"`; `components/brand-name.tsx`, `i18n/dictionaries.ts`, `lib/email/templates.ts`, page metadata, portal copy, `.env.example` sender documentation and the affected tests were updated in the same change.
- Robot models display as `QUBI` and `ERA` (the retired `KAQJ` brand prefix was dropped from public display; model ids, copy and imagery are unchanged).
- The email sender name (`BREVO_SENDER_NAME`) is now `OOFROBOT`.

Remaining `KAQJ` occurrences on `main` are intentional technical identifiers or historical records:

| Location | Kind | Handling |
| --- | --- | --- |
| `lib/auth/origins.ts` (`RETIRED_ORIGINS`) + retired-origin tests (`tests/unit/auth-origins.test.ts`, `tests/integration/trusted-origins.test.ts`, `tests/integration/stale-base-url.test.ts`, `tests/integration/retired-origin-bypass.test.ts`) | Security denylist for the retired `kaqj-robo.vercel.app` origin | Intentional — the retired origin stays deny-listed and regression-tested. |
| `lib/auth.ts` (`kaqj-robo:email-verification-otp:` OTP hash prefix, `cookiePrefix: "kaqj-robo"`) + `tests/integration/auth-foundation.test.ts`, `tests/integration/email-code.test.ts` | Authentication technical identifiers | Intentional — renaming would invalidate existing verification states and sessions. |
| `components/portal/admin-workspace.tsx` (`kaqj-robo-hardware-profiles-v1`, `kaqj-robo-hw-legacy-import-dismissed-v1`) | Legacy browser localStorage keys | Intentional — they identify legacy browser data for the one-time import flow. |
| `package.json` (`kaqj-robo-website`), Turso host examples (`libsql://kaqj-robo-…turso.io` in `db/index.ts` / `.env.example`), `scripts/verify-m1-migration.mjs`, `tests/helpers/scratch-db.ts`, `tests/integration/hardware-profile-api.test.ts` (`@kaqj.test` fixtures) | Package name, infrastructure hostnames, temp-dir prefixes, synthetic test fixtures | Intentional technical identifiers — never user-visible branding. |
| `docs/AUTH-M1.md` (incl. Google Cloud project ids `kaqj-robo-prod` / `kaqj-robo-dev`) | Historical milestone document | Preserve — update only when edited for other reasons. |
| README history notes (`formerly KAQJ ROBO`, legacy `kaqj-qubi` repository, decision D9) | Historical references | Intentional. |
| GitHub repository description ("KAQJ ROBO is the robotics division of KAQJ…") | Repository metadata outside the codebase | Owner action: update in GitHub repository settings. |

## 4. Verification checklist for future agents

1. Search the files you touched for `KAQJ ROBO` and `KAQJ`.
2. Classify every hit: public-facing brand display → replace with `OOFROBOT`; technical identifier or historical record → preserve and mention it in the task summary or PR description.
3. Confirm all new content spells the brand exactly `OOFROBOT`.
4. Confirm robot model names (`QUBI`, `ERA`) were not renamed.
5. Confirm no technical identifier was renamed without an approved migration.

## 5. History

- Before 2026-12-26 the brand was `KAQJ ROBO` and the repositories were named `KAQJ-ROBO` (website) and `KAQJ-ROBO-MINI-OS` (robot OS/firmware).
- The Owner renamed the repositories to `OOFROBOT` and `OOFROBOT-MINI-OS` and adopted `OOFROBOT` as the official brand. `QUBI` remains an existing robot model name and keeps its current naming.
- 2026-12-26: the Owner approved the public branding migration; all public-facing website and email branding now uses `OOFROBOT`, and the robot models display as `QUBI` and `ERA`.
