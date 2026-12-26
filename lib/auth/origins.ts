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
 */

/** The one public production origin (exact spelling; no wildcards). */
export const PRODUCTION_ORIGIN = "https://oofrobot.vercel.app";

/** Local development origin — trusted only outside production builds. */
export const LOCAL_DEVELOPMENT_ORIGIN = "http://localhost:3000";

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
 */
export function resolveBaseURL(env: OriginEnv = process.env): string {
  const explicit = env.BETTER_AUTH_URL;
  if (explicit) return explicit.replace(/\/+$/, "");
  const vercelUrl = env.VERCEL_URL;
  if (vercelUrl) return `https://${vercelUrl}`;
  return LOCAL_DEVELOPMENT_ORIGIN;
}

/**
 * Exact-match origin allowlist handed to Better Auth's `trustedOrigins`.
 *
 * - The resolved baseURL is always trusted: it covers the per-deployment
 *   VERCEL_URL of preview deployments and whatever the environment
 *   explicitly opts into via BETTER_AUTH_URL.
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
  return [...origins];
}
