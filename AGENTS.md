# AGENTS.md — Permanent AI Agent Rules

## 1. Read this file first

Every AI coding agent must read this file before creating, editing, reviewing, or updating any file in this repository. These rules are permanent and apply to all future tasks, not only the task that created them.

## 2. Official brand identity (permanent rule)

- The official brand name is **`OOFROBOT`**.
- `KAQJ ROBO` is the previous brand name and must not be used as the current public-facing brand.
- The exact spelling is `OOFROBOT` — one word, no space, no hyphen. Never write `OFFROBOT`, `OOF ROBOT`, `OofRobot`, `OOF-ROBOT` or any other variation.
- `QUBI` and `ERA` are existing robot model names. Do not rename robot models without explicit Owner approval.
- All newly written user-facing content must use `OOFROBOT`.

## 3. Mandatory steps before editing a file

Before editing any file, the agent must:

1. Inspect the existing file and relevant surrounding code.
2. Identify outdated public-facing `KAQJ ROBO` references.
3. Replace outdated brand references with `OOFROBOT` where appropriate.
4. Ensure all newly written content uses `OOFROBOT`.
5. Check related documentation, UI labels, comments, examples, and configuration where relevant.
6. Avoid introducing new outdated brand references.

## 4. Technical safety — never blind search-and-replace

Not every occurrence of `KAQJ` or `KAQJ ROBO` is a brand display reference. Do NOT perform blind global search-and-replace. Never change the following simply because they contain `KAQJ`:

- Database table and column names; migration history and migration filenames
- API routes and backward-compatibility paths
- Environment variable names and secrets
- Authentication, authorization, OTP, RBAC and Owner/Admin permission logic
- OAuth callback URLs and provider configuration
- GitHub Actions workflow identifiers
- Firmware compatibility identifiers; device IDs and hardware profile IDs
- Existing user records and audit history
- Package names and import paths
- Repository names (e.g. `OOFROBOT-MINI-OS`, legacy `kaqj-qubi`)
- Historical documentation describing previous versions

If a technical identifier genuinely needs renaming, document the reason and propose a safe, separately reviewed migration. Do not execute it without approval.

## 5. Future file update policy

- If an agent later opens an old file and finds `KAQJ ROBO` in a public-facing brand context, it must use `OOFROBOT` when updating that content.
- Do not unnecessarily modify unrelated files just to replace historical references.
- New files must use `OOFROBOT` from the beginning.

## 6. Repository-specific notes (website & admin panel)

- `lib/brand.ts` still exports `BRAND_NAME = "KAQJ ROBO"` with an instruction block written before the OOFROBOT rename. This constant is centralized technical plumbing: changing it alters UI text, email templates and metadata in one step, so its migration must be a separately reviewed task (update the constant, then verify `components/brand-name.tsx`, `i18n/dictionaries.ts`, `lib/email/templates.ts`, page metadata and the affected tests). Until that migration is approved and executed, do not add new raw `"KAQJ ROBO"` literals anywhere.
- Robot product marks `KAQJ QUBI` and `KAQJ ERA` (in `lib/site.ts`, the homepage showcase and this README) are robot model names, not the brand; leave them unchanged unless the Owner approves a model-name migration.
- `docs/AUTH-M1.md` and other milestone documents are historical records; update their branding only when you edit them for other reasons.
- The repositories were renamed by the Owner (`KAQJ-ROBO` → `OOFROBOT`, `KAQJ-ROBO-MINI-OS` → `OOFROBOT-MINI-OS`). Old URLs redirect, but always verify repository identity (remotes, default branch) before assuming names or URLs.

## 7. Validation checklist before finishing any task

- [ ] No new `KAQJ ROBO` public-facing brand references were introduced.
- [ ] All new user-facing content uses the exact spelling `OOFROBOT`.
- [ ] Robot model names (`QUBI`, `ERA`) were not renamed.
- [ ] Technical identifiers listed in Section 4 were preserved.
- [ ] Files touched in the task were searched for `KAQJ ROBO`; every remaining hit is intentional (technical identifier, legacy plumbing, or historical record) and noted in the task summary or PR description.
- [ ] Nothing in the change contradicts `docs/BRAND-NAMING.md`.

## 8. Reference

- Full brand guide: `docs/BRAND-NAMING.md`.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
