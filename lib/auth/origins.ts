/**
 * Deployment origin policy for Better Auth — server-only, pure, no secrets.
 *
 * Split out of lib/auth.ts so the trusted-origin rules are unit-testable
 * without building a database or an auth instance (the wired-up behavior is
 * covered by tests/integration/trusted-origins.test.ts against the real
 * Better Auth handler).
 *
 * History: the production origin used to be hardcoded in lib/auth.ts as
 * `https://kaqj-robo.vercel.app` inside `trustedOrigins`. The Vercel project
 * (and the repository) were renamed to OOFROBOT on 2026-12-26, so production
 * now serves `https://oofrobot.vercel.app` while the old KAQJ domain no
 * longer routes to this application. The retired domain is intentionally
 * NOT kept in the allowlist: a stale trust anchor for a domain this app does
 * not control would only widen the CSRF surface. If the Owner ever re-points
 * the old domain at this app, it must be re-added explicitly (see
 * docs/AUTH-M1.md for the environment matrix).
 *
 * Security note on retired origins: Better Auth implicitly trusts the origin
 * of its `baseURL` option — its getTrustedOrigins() pushes the baseURL origin
 * into the effective allowlist BEFORE any `trustedOrigins` entry (verified
 * against better-auth 1.7.32 dist/context/helpers.mjs). A clean array is
 * therefore not enough: if the environment still carried the retired domain
 * (e.g. BETTER_AUTH_URL kept the pre-rename value), it would stay trusted
 * through the baseURL alone. resolveBaseURL() drops retired origins at the
 * source and buildTrustedOrigins() filters them again as defense in depth,
 * so the retired domain can never become a trust anchor by any path.
 */

/** The one public production origin (exact spelling; no wildcards). */
export const PRODUCTION_ORIGIN = "https://oofrobot.vercel.app";

/** Local development origin — trusted only outside production builds. */
export const LOCAL_DEVELOPMENT_ORIGIN = "http://localhost:3000";

/**
 * Origins retired with the 2026-12-26 OOFROBOT rename. They no longer route
 * to this application and must never become trust anchors again — not via
 * `trustedOrigins`, and not via a stale `BETTER_AUTH_URL`/`VERCEL_URL` either
 * (Better Auth implicitly trusts the baseURL origin, so a retired deployment
 * URL has to be dropped at the source). Re-adding one of these is an explicit
 * trust decision: edit this list deliberately, never through configuration.
 */
export const RETIRED_ORIGINS: readonly string[] = ["https://kaqj-robo.vercel.app"];

/**
 * Exact retired-origin match: origin-shaped, case-insensitive, trailing
 * slashes ignored. Wildcards are deliberately not supported — the retired
 * list is an exact denylist, nothing wider.
 */
export function isRetiredOrigin(origin: string): boolean {
  const normalized = origin.trim().replace(/\/+$/, "").toLowerCase();
  return RETIRED_ORIGINS.some((retired) => retired === normalized);
}

/** The environment variables this module reads (injectable for tests). */
export interface OriginEnv {
  BETTER_AUTH_URL?: string;
  VERCEL_URL?: string;
  NODE_ENV?: string;
}

/**
 * D1/D7 — derive the deployment base URL without any NEXT_PUBLIC_ variable:
 * BETTER_AUTH_URL when set (Vercel per-environment), else VERCEL_URL
 * (preview deployments), else localhost for local development. Trailing
 * slashes are stripped so Better Auth receives an origin-shaped URL.
 *
 * Retired origins are skipped at every step: a stale BETTER_AUTH_URL or
 * VERCEL_URL still carrying the pre-rename domain falls through to the next
 * candidate instead of becoming the baseURL — otherwise Better Auth would
 * trust the retired origin implicitly via its baseURL handling. If every
 * deployment candidate is retired or unset, a production build falls back to
 * the canonical production origin (never to localhost: the baseURL origin is
 * always a trust anchor, and localhost must stay development-only); outside
 * production builds the localhost fallback remains for local development.
 */
export function resolveBaseURL(env: OriginEnv = process.env): string {
  const explicit = env.BETTER_AUTH_URL;
  if (explicit && !isRetiredOrigin(explicit)) return explicit.replace(/\/+$/, "");
  const vercelUrl = env.VERCEL_URL;
  if (vercelUrl && !isRetiredOrigin(`https://${vercelUrl}`)) return `https://${vercelUrl}`;
  if (env.NODE_ENV === "production") return PRODUCTION_ORIGIN;
  return LOCAL_DEVELOPMENT_ORIGIN;
}

/**
 * Exact-match origin allowlist handed to Better Auth's `trustedOrigins`.
 *
 * - The resolved baseURL is trusted: it covers the per-deployment
 *   VERCEL_URL of preview deployments and whatever the environment
 *   explicitly opts into via BETTER_AUTH_URL — EXCEPT retired origins,
 *   which are always dropped (they must never become trust anchors again,
 *   however they arrive).
 * - The canonical production origin is ALWAYS trusted explicitly, even when
 *   BETTER_AUTH_URL is unset or still points at a renamed domain, so a
 *   production domain change can never block sign-in again (this is the fix
 *   for the "[Better Auth]: Invalid origin: https://oofrobot.vercel.app"
 *   incident on POST /api/auth/sign-in/email).
 * - localhost is trusted ONLY outside production builds (next dev, vitest) —
 *   a production server must never accept a browser Origin of localhost.
 *   (Previously localhost was trusted unconditionally, in production too.)
 *
 * Every entry is an exact origin string: no wildcard subdomains, and Better
 * Auth's origin validation itself stays fully enabled.
 */
export function buildTrustedOrigins(
  baseURL: string,
  env: OriginEnv = process.env,
): string[] {
  const origins = new Set<string>([baseURL, PRODUCTION_ORIGIN]);
  if (env.NODE_ENV !== "production") {
    origins.add(LOCAL_DEVELOPMENT_ORIGIN);
  }
  /* Defense in depth: even if a retired origin ever reaches this function
   * (from a stale env resolved by other code, a test, or a future call
   * site), it cannot survive into the allowlist handed to Better Auth. */
  return [...origins].filter((origin) => !isRetiredOrigin(origin));
}
