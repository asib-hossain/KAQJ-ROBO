/**
 * The protected brand name (Owner requirement: "Global Brand Name & Mina
 * Font Consistency").
 *
 * Rules:
 * - The name is exactly `KAQJ ROBO` in every language (bn, en and any
 *   future locale). It is never translated, transliterated or localized
 *   (never "কেএকিউজে রোবো" or similar variants).
 * - Capitalization and spacing are preserved: `KAQJ ROBO`.
 * - Every user-facing occurrence must render through `BrandName` or
 *   `withBrand` (components/brand-name.tsx) so the Mina wordmark treatment
 *   is applied automatically. Non-user-facing strings (metadata, sender
 *   name, docs) must still use this constant instead of a raw literal.
 *
 * Note: robot product names (`KAQJ QUBI`, `KAQJ ERA` in lib/site.ts) are
 * separate product marks and are intentionally NOT covered by this rule.
 */
export const BRAND_NAME = "KAQJ ROBO" as const;
