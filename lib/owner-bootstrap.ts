import { createHash, timingSafeEqual } from "node:crypto";

import { normalizePhone } from "@/lib/auth/normalize";
import { EMAIL_PATTERN } from "@/lib/auth/validation";

/**
 * ENV-based Owner Bootstrap — configuration and secret handling (server-only).
 *
 * This is the configuration layer for the one-time owner provisioning path
 * documented in docs/OWNER-BOOTSTRAP.md. It lets the Owner provision the
 * primary `owner` account from the deployed server itself, so the Turso
 * credentials never have to be supplied to a local script.
 *
 * Division of labor (mirrors the rest of the codebase):
 * - THIS module: environment parsing, secret strength, constant-time secret
 *   comparison, output masking. Pure — no database, no request objects.
 * - db/queries/owner-bootstrap.ts: the account preconditions battery, the
 *   scoped promotion, the immutable audit rows and the disable flag. It
 *   reuses the exact safeguards of scripts/provision-owner.mjs (existing
 *   account, verified email, customer role, single-row scoped UPDATE) plus
 *   the Admin Management conventions (fail-closed states, INSERT-only
 *   admin_audit_logs entries, DB-backed rate limiting).
 *
 * Security invariants enforced here:
 * - No identity is ever accepted from a request: OWNER_EMAIL and OWNER_PHONE
 *   come exclusively from server-side environment variables.
 * - OWNER_BOOTSTRAP_SECRET must be a strong one-time secret (>= 32 chars)
 *   and is compared in constant time; it is never logged or echoed.
 * - The configured email/phone are only ever rendered masked.
 */

/** Environment variable names — exactly the contract documented in .env.example. */
export const OWNER_BOOTSTRAP_ENV = {
  email: "OWNER_EMAIL",
  phone: "OWNER_PHONE",
  secret: "OWNER_BOOTSTRAP_SECRET",
} as const;

/** Minimum accepted length for OWNER_BOOTSTRAP_SECRET (`openssl rand -base64 32` yields 44). */
export const OWNER_BOOTSTRAP_SECRET_MIN_LENGTH = 32;

export type OwnerBootstrapConfig = {
  /** Canonical (trimmed, lowercased) owner email from OWNER_EMAIL. */
  ownerEmail: string;
  /** Canonical E.164 phone from OWNER_PHONE via the shared normalizePhone(). */
  ownerPhone: string;
  /** The configured one-time bootstrap secret (never logged, never echoed). */
  secret: string;
};

export type OwnerBootstrapConfigReason =
  | "not_configured"
  | "invalid_email"
  | "invalid_phone"
  | "weak_secret";

export type OwnerBootstrapConfigResult =
  | { ok: true; config: OwnerBootstrapConfig }
  | { ok: false; reason: OwnerBootstrapConfigReason; missing: string[] };

/**
 * Deterministic strength gate for OWNER_BOOTSTRAP_SECRET. It is not a
 * password-strength oracle — it rejects the obviously weak values an
 * operator could fat-finger (too short, single repeated character, known
 * placeholder phrases, values containing the owner email or phone). The
 * documented generator (`openssl rand -base64 32`) always passes.
 */
export function isStrongBootstrapSecret(
  secret: string,
  ownerEmail: string,
  ownerPhone: string,
): boolean {
  if (secret.length < OWNER_BOOTSTRAP_SECRET_MIN_LENGTH) return false;
  /* A single character repeated (e.g. "aaaa…") is not a secret. */
  if (/^(.)\1+$/.test(secret)) return false;
  const weakPhrases = [
    "changeme",
    "change-me",
    "password",
    "bootstrap",
    "owner-bootstrap",
    "owner-bootstrap-secret",
    "letmein",
    "secret",
  ];
  /* A length-passing value that still embeds a placeholder phrase is
   * derived from it, not randomly generated (e.g. a repeated phrase). */
  const lowerSecret = secret.toLowerCase();
  if (weakPhrases.some((phrase) => lowerSecret.includes(phrase))) return false;
  /* The secret must not embed the identity it is supposed to protect — in
   * any spelling, e.g. "+8801929143911" or its digits-only form. */
  if (ownerEmail && lowerSecret.includes(ownerEmail.toLowerCase())) {
    return false;
  }
  if (ownerPhone) {
    if (secret.includes(ownerPhone)) return false;
    const phoneDigits = ownerPhone.replace(/\D/g, "");
    if (phoneDigits.length >= 8 && secret.includes(phoneDigits)) return false;
  }
  return true;
}

/**
 * Constant-time comparison of the presented secret against the configured
 * one. Both sides are hashed first so the comparison length is fixed
 * (timingSafeEqual requires equal lengths) and no length information leaks.
 */
export function bootstrapSecretMatches(
  provided: string,
  configured: string,
): boolean {
  const providedDigest = createHash("sha256").update(provided, "utf8").digest();
  const configuredDigest = createHash("sha256")
    .update(configured, "utf8")
    .digest();
  return timingSafeEqual(providedDigest, configuredDigest);
}

/**
 * Same masking convention as scripts/provision-owner.mjs: first two local
 * characters + asterisks + domain, so responses and logs never carry the
 * full address.
 */
export function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!domain) return "***";
  const head = local.slice(0, 2);
  return `${head}${"*".repeat(Math.max(local.length - 2, 2))}@${domain}`;
}

/**
 * Reads and validates the bootstrap triplet from the environment (injectable
 * for tests). Missing variables and invalid/weak values are distinguished so
 * the server log can tell the operator exactly what to fix — while the HTTP
 * surface answers with one uniform, information-free 404 for both cases.
 */
export function readOwnerBootstrapConfig(
  env: Record<string, string | undefined> = process.env,
): OwnerBootstrapConfigResult {
  const rawEmail = (env[OWNER_BOOTSTRAP_ENV.email] ?? "").trim();
  const rawPhone = (env[OWNER_BOOTSTRAP_ENV.phone] ?? "").trim();
  const rawSecret = (env[OWNER_BOOTSTRAP_ENV.secret] ?? "").trim();

  const missing = [
    [OWNER_BOOTSTRAP_ENV.email, rawEmail],
    [OWNER_BOOTSTRAP_ENV.phone, rawPhone],
    [OWNER_BOOTSTRAP_ENV.secret, rawSecret],
  ]
    .filter(([, value]) => value.length === 0)
    .map(([name]) => name);

  if (missing.length > 0) {
    return { ok: false, reason: "not_configured", missing };
  }

  const ownerEmail = rawEmail.trim().toLowerCase();
  if (!ownerEmail || !EMAIL_PATTERN.test(ownerEmail)) {
    return { ok: false, reason: "invalid_email", missing: [] };
  }

  const ownerPhone = normalizePhone(rawPhone);
  if (!ownerPhone) {
    return { ok: false, reason: "invalid_phone", missing: [] };
  }

  if (!isStrongBootstrapSecret(rawSecret, ownerEmail, ownerPhone)) {
    return { ok: false, reason: "weak_secret", missing: [] };
  }

  return {
    ok: true,
    config: { ownerEmail, ownerPhone, secret: rawSecret },
  };
}
