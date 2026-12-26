/**
 * The protected brand name (Owner requirement: "Global Brand Name & Mina
 * Font Consistency"; migrated to OOFROBOT by the approved 2026-12-26
 * public branding migration).
 *
 * Rules:
 * - The official brand is `OOFROBOT` — one word, no space, no hyphen
 *   (never "OFFROBOT", "OOF ROBOT", "OofRobot" or "OOF-ROBOT").
 * - The name is exactly `OOFROBOT` in every language (bn, en and any
 *   future locale). It is never translated, transliterated or localized.
 * - Every user-facing occurrence must render through `BrandName` or
 *   `withBrand` (components/brand-name.tsx) so the Mina wordmark treatment
 *   is applied automatically. Non-user-facing strings (metadata, sender
 *   name, docs) must still use this constant instead of a raw literal.
 * - The retired `KAQJ ROBO` name must never appear in public-facing
 *   content again; remaining `KAQJ` strings in the repo are technical
 *   identifiers (see docs/BRAND-NAMING.md §3).
 *
 * Note: robot model names (`QUBI`, `ERA` in lib/site.ts) are separate
 * product marks and are intentionally NOT covered by this rule.
 */
export const BRAND_NAME = "OOFROBOT" as const;
