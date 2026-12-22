/**
 * M1 — pure redirect-path validation (flows F2/F7). Deliberately free of any
 * server-only import so both client components (login form) and server code
 * (page guards) can share the exact same rule.
 *
 * Same-origin path only: no scheme, no protocol-relative URLs, no
 * backslashes — a `?next=` parameter can never bounce the user off-site.
 */
import { isLocale } from "@/i18n/config";

/** Same-origin path gate (kept byte-identical — see tests/unit/authorize.test.ts). */
export function isSafeRedirectPath(value: string | undefined | null): boolean {
  if (!value) return false;
  if (!value.startsWith("/")) return false;
  if (value.startsWith("//") || value.startsWith("/\\")) return false;
  if (
    value.includes("://") ||
    value.includes("\\\\") ||
    value.includes("\n") ||
    value.includes("\r")
  ) {
    return false;
  }
  return true;
}

/**
 * Redirect hardening — allowlist of safe internal destinations for `?next=`.
 *
 * `isSafeRedirectPath` only proves a value is a same-origin path; a crafted
 * or mistyped destination such as `/deshboard` still passes and would 404
 * after login or after the OTP verification step. This second, stricter gate
 * accepts exactly the locale-less suffixes of the app's real protected routes
 * (never invented or renamed):
 *
 * - `/dashboard`         → app/[locale]/dashboard (customer dashboard)
 * - `/admin`             → app/[locale]/admin     (owner-only, re-gated server-side)
 * - `/complete-profile`  → app/[locale]/complete-profile
 *
 * The callers prepend the locale themselves (`/${locale}${destination}`), so
 * a locale-prefixed `next` (as emitted by the page guards, e.g.
 * `next=/%{locale}/dashboard`) is normalized here by stripping a valid
 * leading `bn`/`en` segment — fixing the double-prefix that previously
 * produced `/en/en/dashboard`. Query and hash fragments are dropped; anything
 * that does not match the allowlist exactly (including `/deshboard`,
 * traversal attempts or unknown pages) returns `undefined` and the callers
 * fall back to their default dashboard destination.
 *
 * Still pure and server-import-free, so both the server pages and the client
 * forms can share the exact same rule. OTP generation, verification, expiry,
 * attempts, resend behaviour and every other auth flow are untouched — this
 * only decides WHERE a redirect may point.
 */
const SAFE_INTERNAL_DESTINATIONS = new Set<string>([
  "/dashboard",
  "/admin",
  "/complete-profile",
]);

export function toSafeInternalDestination(
  value: string | undefined | null,
): string | undefined {
  if (!value || !isSafeRedirectPath(value)) return undefined;

  /* Drop query/hash, then normalize one optional leading locale segment. */
  const path = value.split(/[?#]/, 1)[0] ?? "";
  const segments = path.split("/");
  if (segments.length > 1 && isLocale(segments[1])) segments.splice(1, 1);
  const destination = segments.join("/") || "/";

  return SAFE_INTERNAL_DESTINATIONS.has(destination) ? destination : undefined;
}
