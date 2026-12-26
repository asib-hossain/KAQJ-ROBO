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
 * of its `baseURL` option and derives every trust anchor through WHATWG URL
 * parsing — verified against better-auth 1.7.32 dist:
 * - dist/context/helpers.mjs getTrustedOrigins() pushes the baseURL origin
 *   into the effective allowlist BEFORE any `trustedOrigins` entry:
 *   `trustedOrigins.push(new URL(baseURL).origin)`;
 * - dist/auth/trusted-origins.mjs matchesOriginPattern() compares the
 *   request origin against each entry as `pattern === getOrigin(url)`.
 * Because Better Auth parses URLs, a retired-origin check built on raw
 * string comparison is bypassable: a stale environment value such as
 * `https://kaqj-robo.vercel.app:443` or
 * `https://kaqj-robo.vercel.app/anything` looks different as a string, but
 * parses to the retired origin inside Better Auth — the retired origin
 * would re-enter as the implicitly trusted baseURL anchor. Every check in
 * this module therefore canonicalizes candidates to their PARSED origin
 * (lowercase scheme and host, explicit default port dropped, no
 * path/query/fragment/userinfo, no FQDN trailing dot) and compares that —
 * the exact form Better Auth derives on its side. Unparseable or non-HTTP
 * values return null and are never trusted (resolveBaseURL skips them,
 * buildTrustedOrigins drops them). If every deployment candidate is retired
 * or invalid or unset, a production build falls back to the canonical
 * production origin — never localhost (the baseURL origin is always an
 * implicit trust anchor).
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
 * Canonical origin form of a candidate trust value, or null when the value
 * is NOT a usable http(s) URL with a hostname.
 *
 * Canonicalization mirrors exactly what Better Auth derives from every trust
 * input (see the security note above): lowercase scheme and host, explicit
 * default ports dropped (:443 on https, :80 on http), path, query, fragment
 * and userinfo dropped, and the fully-qualified-domain trailing dot stripped
 * (every browser treats `host.` and `host` as the same origin). The WHATWG
 * URL parser used here is the same one Better Auth applies, so a value that
 * parses differently on either side cannot exist.
 *
 * Two strictness modes:
 * - STRICT (default, used for trust-entry acceptance): the value must parse
 *   as an absolute URL as given. Non-HTTP schemes and unparseable garbage
 *   return null — such values must never become trust anchors, so
 *   resolveBaseURL() skips them and buildTrustedOrigins() drops them (an
 *   invalid baseURL would also make Better Auth's
 *   `new URL(baseURL).origin` throw at request time).
 * - LENIENT (allowSchemeless, used ONLY for denylist matching inside
 *   isRetiredOrigin): scheme-less values (e.g. VERCEL_URL-style bare
 *   hostnames) are additionally interpreted as https first, then http — a
 *   denylist match on either is still the retired trust anchor.
 */
function parseCanonicalOrigin(value: string, allowSchemeless = false): string | null {
  const trimmed = value.trim();
  if (trimmed === "") return null;
  const attempts =
    allowSchemeless && !/^https?:\/\//i.test(trimmed)
      ? [`https://${trimmed}`, `http://${trimmed}`]
      : [trimmed];
  for (const attempt of attempts) {
    let url: URL;
    try {
      url = new URL(attempt);
    } catch {
      continue;
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") continue;
    let host = url.hostname.toLowerCase();
    /* WHATWG keeps the trailing dot of a fully qualified domain; browsers
     * treat it as the same host. */
    while (host.endsWith(".")) host = host.slice(0, -1);
    if (host === "") continue;
    /* new URL() already drops an explicit default port; the recomputation is
     * defense in depth. A NON-default port is kept: a different port is a
     * genuinely different origin (URL spec) and must not be silently folded
     * into the denylist. */
    const defaultPort = url.protocol === "https:" ? "443" : "80";
    const port = url.port === "" || url.port === defaultPort ? "" : `:${url.port}`;
    return `${url.protocol}//${host}${port}`;
  }
  return null;
}

/** The retired origins in their canonical parsed form (precomputed once). */
const RETIRED_ORIGIN_SET: ReadonlySet<string> = new Set(
  RETIRED_ORIGINS.map((origin) => parseCanonicalOrigin(origin, true)).filter(
    (origin): origin is string => origin !== null,
  ),
);

/**
 * Retired-origin check on the CANONICAL parsed origin.
 *
 * Returns true only when the value parses to exactly one of RETIRED_ORIGINS
 * (i.e. `https://kaqj-robo.vercel.app`). Cosmetic variants cannot smuggle
 * the retired origin past this check: an explicit default port (:443), a
 * path suffix (/anything), a query string, a fragment, trailing slashes,
 * uppercase hosts, an FQDN trailing dot, or userinfo all canonicalize to
 * the same parsed origin. Genuinely different origins never match:
 * lookalike domains (kaqj-robo.vercel.app.evil.example,
 * evil-kaqj-robo.vercel.app), non-default ports, other schemes, and the
 * live production origin. The denylist stays an exact origin list —
 * widening it is an explicit trust decision, never an inference. Wildcards
 * are deliberately not supported.
 */
export function isRetiredOrigin(value: string): boolean {
  /* Lenient mode: a bare retired hostname (VERCEL_URL form) is still the
   * retired trust anchor, so denylist matching interprets scheme-less
   * values as https first, then http. */
  const origin = parseCanonicalOrigin(value, true);
  return origin !== null && RETIRED_ORIGIN_SET.has(origin);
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
 * Candidates are accepted only when they parse as http(s) URLs AND their
 * canonical origin is not retired. Retired origins are skipped at every
 * step — including URL-cosmetic variants (explicit default port, path,
 * query, fragment, case, userinfo): a stale BETTER_AUTH_URL or VERCEL_URL
 * still carrying the pre-rename domain falls through to the next candidate
 * instead of becoming the baseURL, otherwise Better Auth would trust the
 * retired origin implicitly via its baseURL handling. Unparseable values
 * are skipped the same way (an invalid value must never become the baseURL,
 * whose origin is always implicitly trusted and whose parsing would throw
 * inside Better Auth at request time). If every deployment candidate is
 * retired/invalid/unset, a production build falls back to the canonical
 * production origin (never to localhost: the baseURL origin is always a
 * trust anchor, and localhost must stay development-only); outside
 * production builds the localhost fallback remains for local development.
 */
export function resolveBaseURL(env: OriginEnv = process.env): string {
  /* A candidate may become the baseURL only when it parses as an http(s)
   * URL and its canonical origin is not retired. */
  const usable = (candidate: string): boolean => {
    const origin = parseCanonicalOrigin(candidate);
    return origin !== null && !isRetiredOrigin(origin);
  };

  const explicit = env.BETTER_AUTH_URL?.trim();
  if (explicit && usable(explicit)) return explicit.replace(/\/+$/, "");
  const vercelUrl = env.VERCEL_URL?.trim();
  if (vercelUrl && usable(`https://${vercelUrl}`)) {
    return `https://${vercelUrl}`.replace(/\/+$/, "");
  }
  if (env.NODE_ENV === "production") return PRODUCTION_ORIGIN;
  return LOCAL_DEVELOPMENT_ORIGIN;
}

/**
 * Exact canonical-origin allowlist handed to Better Auth's `trustedOrigins`.
 *
 * - The resolved baseURL is trusted: it covers the per-deployment
 *   VERCEL_URL of preview deployments and whatever the environment
 *   explicitly opts into via BETTER_AUTH_URL — EXCEPT retired origins,
 *   which are always dropped (they must never become trust anchors again,
 *   however they arrive — including via URL-cosmetic variants of a retired
 *   URL), and EXCEPT invalid values, which are dropped too (an unparseable
 *   baseURL must never enter the allowlist).
 * - The canonical production origin is ALWAYS trusted explicitly, even when
 *   BETTER_AUTH_URL is unset or still points at a renamed domain, so a
 *   production domain change can never block sign-in again (this is the fix
 *   for the "[Better Auth]: Invalid origin: https://oofrobot.vercel.app"
 *   incident on POST /api/auth/sign-in/email).
 * - localhost is trusted ONLY outside production builds (next dev, vitest) —
 *   a production server must never accept a browser Origin of localhost.
 *   (Previously localhost was trusted unconditionally, in production too.)
 *
 * Every candidate is canonicalized to its parsed origin before entering the
 * allowlist — the exact string form Better Auth's middleware compares
 * against (`pattern === getOrigin(url)`). Every entry is an exact origin
 * string: no wildcard subdomains, and Better Auth's origin validation itself
 * stays fully enabled.
 */
export function buildTrustedOrigins(
  baseURL: string,
  env: OriginEnv = process.env,
): string[] {
  const origins = new Set<string>();
  const addUsable = (candidate: string): void => {
    const origin = parseCanonicalOrigin(candidate);
    if (origin === null || isRetiredOrigin(origin)) return;
    origins.add(origin);
  };
  addUsable(baseURL);
  addUsable(PRODUCTION_ORIGIN);
  if (env.NODE_ENV !== "production") {
    addUsable(LOCAL_DEVELOPMENT_ORIGIN);
  }
  /* Defense in depth: even if a retired origin ever reaches this function
   * (from a stale env resolved by other code, a test, or a future call
   * site), it cannot survive into the allowlist handed to Better Auth —
   * in canonical form or in any URL-cosmetic variant. */
  return [...origins];
}
