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

## 3. Known legacy references on `main` (inventory, 2026-12-26)

Collected during the OOFROBOT brand-rules task. Verify before acting — the codebase changes over time.

| Location | Kind | Handling |
| --- | --- | --- |
| `lib/brand.ts` (`BRAND_NAME = "KAQJ ROBO"`) | Centralized brand constant with an old brand instruction block | **Pending reviewed migration.** Change the constant in one place, then verify `components/brand-name.tsx`, `i18n/dictionaries.ts`, `lib/email/templates.ts`, page metadata and affected tests. Do not execute without approval. |
| `i18n/dictionaries.ts`, `components/brand-name.tsx`, `app/globals.css`, `components/portal/customer-dashboard.tsx`, `components/portal/admin-workspace.tsx`, `lib/email/templates.ts` | Brand display text | Update opportunistically when those files are edited; ideally together with the `lib/brand.ts` migration. |
| `db/schema.ts`, `db/index.ts`, `next.config.ts`, `.env.example`, `tests/unit/brevo.test.ts` | Mixed: technical identifiers and display strings | Preserve technical identifiers; update only display strings when those files are edited for other reasons. |
| `docs/AUTH-M1.md` | Historical milestone document | Update only when edited for other reasons. |
| Robot product marks `KAQJ QUBI`, `KAQJ ERA` | Robot model names | Keep until the Owner approves a model-name migration. |

## 4. Verification checklist for future agents

1. Search the files you touched for `KAQJ ROBO` and `KAQJ`.
2. Classify every hit: public-facing brand display → replace with `OOFROBOT`; technical identifier or historical record → preserve and mention it in the task summary or PR description.
3. Confirm all new content spells the brand exactly `OOFROBOT`.
4. Confirm robot model names (`QUBI`, `ERA`) were not renamed.
5. Confirm no technical identifier was renamed without an approved migration.

## 5. History

- Before 2026-12-26 the brand was `KAQJ ROBO` and the repositories were named `KAQJ-ROBO` (website) and `KAQJ-ROBO-MINI-OS` (robot OS/firmware).
- The Owner renamed the repositories to `OOFROBOT` and `OOFROBOT-MINI-OS` and adopted `OOFROBOT` as the official brand. `QUBI` remains an existing robot model name and keeps its current naming.
