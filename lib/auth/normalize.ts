/**
 * M1 — email/phone normalization shared by registration, Google profile
 * completion and uniqueness checks (Owner authorization, Section 3 rule 4:
 * "Normalize email and phone numbers before uniqueness checks").
 *
 * These functions are pure and dependency-free so they can be unit-tested and
 * reused on both the client (instant feedback) and the server (enforcement).
 *
 * Phone policy (documented in docs/AUTH-M1.md):
 * - strip spaces, dashes, parentheses and dots;
 * - "00" international prefix → "+";
 * - Bangladeshi local mobile "01XXXXXXXXX" → "+880XXXXXXXXX";
 * - bare "880XXXXXXXXXX" (12 digits after 880) → "+880XXXXXXXXXX";
 * - digits-only E.164-ish numbers (10–15 digits) → "+" prefix.
 */

/** Lowercase and trim; Better Auth also lowercases emails server-side. */
export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

const MIN_E164_DIGITS = 10;
const MAX_E164_DIGITS = 15;

/**
 * Returns the normalized phone or `null` when the input is not a plausible
 * phone number (10–15 digits after cleanup).
 */
export function normalizePhone(raw: string): string | null {
  let digits = raw.trim().replace(/[ .()\-\u2013\u2014]/g, "");

  if (digits.startsWith("00")) {
    digits = `+${digits.slice(2)}`;
  } else if (/^01\d{9}$/.test(digits)) {
    /* Bangladeshi local mobile, e.g. 01712345678. */
    return `+880${digits.slice(1)}`;
  } else if (/^8801\d{9}$/.test(digits)) {
    /* BD country code without the plus, e.g. 8801712345678. */
    return `+${digits}`;
  }

  if (!/^\+?\d+$/.test(digits)) return null;

  /* E.164 national numbers never start with 0 — reject mistyped local
   * numbers that failed the Bangladeshi patterns above. */
  const significant = digits.startsWith("+") ? digits.slice(1) : digits;
  if (significant.startsWith("0")) return null;

  const digitCount = significant.length;
  if (digitCount < MIN_E164_DIGITS || digitCount > MAX_E164_DIGITS) {
    return null;
  }

  return digits.startsWith("+") ? digits : `+${digits}`;
}

/**
 * A confirmed E.164 phone as collected by registration / profile completion.
 * Strictly requires the leading "+" so the stored representation is
 * unambiguous and the unique index behaves predictably.
 */
export function isCanonicalPhone(value: string): boolean {
  return /^\+\d{10,15}$/.test(value);
}

/** True when the two normalization outputs describe the same phone. */
export function samePhone(a: string, b: string): boolean {
  return normalizePhone(a) !== null && normalizePhone(a) === normalizePhone(b);
}
