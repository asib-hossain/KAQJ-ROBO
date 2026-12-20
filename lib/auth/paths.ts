/**
 * M1 — pure redirect-path validation (flows F2/F7). Deliberately free of any
 * server-only import so both client components (login form) and server code
 * (page guards) can share the exact same rule.
 *
 * Same-origin path only: no scheme, no protocol-relative URLs, no
 * backslashes — a `?next=` parameter can never bounce the user off-site.
 */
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
