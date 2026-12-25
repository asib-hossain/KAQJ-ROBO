import { NextResponse } from "next/server";

import { getDatabase } from "@/db";
import {
  enforceOwnerBootstrapRateLimit,
  runOwnerBootstrap,
  type OwnerBootstrapRefusal,
} from "@/db/queries/owner-bootstrap";
import {
  bootstrapSecretMatches,
  readOwnerBootstrapConfig,
} from "@/lib/owner-bootstrap";

export const dynamic = "force-dynamic";

/**
 * ENV-based Owner Bootstrap — one-time provisioning surface for the PRIMARY
 * owner account (docs/OWNER-BOOTSTRAP.md). This is NOT a registration
 * endpoint: it creates no accounts and accepts NO identity fields. Every
 * identity input comes from server-side environment variables
 * (OWNER_EMAIL / OWNER_PHONE); the only thing a request carries is proof of
 * the one-time bootstrap secret. The account itself must already exist and
 * pass the full precondition battery in db/queries/owner-bootstrap.ts
 * (exact email + phone match, verified email, customer role, not suspended,
 * no other owner), which reuses the safeguards of the out-of-band
 * scripts/provision-owner.mjs. Every secret-authenticated outcome — success
 * or refusal — is recorded in the immutable admin_audit_logs trail, and the
 * mechanism disables itself after success via a site_settings flag.
 *
 * Fail-closed by construction:
 * - unset or invalid configuration  → uniform 404 (reason only in server logs);
 * - rate limit (5 / 15 min per IP)  → 429, applied BEFORE the secret check;
 * - wrong/missing secret            → uniform 401, no audit row, no details;
 * - any other method                → 405 (no GET handler is exported).
 */

const SECRET_HEADER = "x-owner-bootstrap-secret";

/** Uniform 404 — identical for "not configured" and "invalid config". */
function notFound(): NextResponse {
  return NextResponse.json({ error: "not_found" }, { status: 404 });
}

/**
 * Client IP for the rate limiter — ONLY platform-provided headers.
 *
 * Verified against Vercel's edge-network documentation
 * (vercel.com/docs/edge-network/headers → request headers):
 * - `x-vercel-forwarded-for` carries Vercel's own view of the client IP and
 *   is NOT rewritten by a proxy deployed in front of Vercel — that is its
 *   documented purpose ("x-forwarded-for could be overwritten if you're
 *   using a proxy on top of Vercel");
 * - `x-real-ip` is set by the edge network to the same value;
 * - `x-forwarded-for` is also overwritten by Vercel ("to prevent IP
 *   spoofing"), but a proxy on top of Vercel may rewrite it — so it is
 *   deliberately NOT read here, and a client-supplied XFF value can never
 *   influence the rate-limit key.
 *
 * Off Vercel (local development, tests) neither trusted header exists;
 * every caller then shares the single "unknown" bucket — fail-closed: the
 * limiter stays bounded, just coarser.
 */
function clientIp(request: Request): string {
  const vercelForwarded = request.headers
    .get("x-vercel-forwarded-for")
    ?.split(",")[0]
    ?.trim();
  if (vercelForwarded) return vercelForwarded;

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  return "unknown";
}

const REFUSAL_STATUS: Record<OwnerBootstrapRefusal, number> = {
  account_not_found: 404,
  phone_mismatch: 409,
  email_not_verified: 409,
  target_suspended: 409,
  target_not_customer: 409,
  owner_already_exists: 409,
};

const REFUSAL_MESSAGES: Record<OwnerBootstrapRefusal, string> = {
  account_not_found:
    "No account matches OWNER_EMAIL yet. Register through the public form, then retry.",
  phone_mismatch:
    "The account's stored phone does not match OWNER_PHONE. Update the profile phone (or OWNER_PHONE) to the exact account value and retry.",
  email_not_verified:
    "The account's email is not verified yet. Complete the OTP verification first — it is never bypassed.",
  target_suspended:
    "Suspended accounts cannot be promoted through bootstrap.",
  target_not_customer:
    "Bootstrap only applies to customer accounts.",
  owner_already_exists:
    "A different owner account already exists. Bootstrap provisions the primary owner only.",
};

/** POST /api/owner-bootstrap — trigger the one-time primary-owner promotion. */
export async function POST(request: Request): Promise<NextResponse> {
  /* 1. Configuration gate. Both "not configured" and "invalid/weak" answer
   * the same uniform 404; the distinguishing reason goes to server logs only
   * (variable names and validation outcomes — never values). */
  const config = readOwnerBootstrapConfig();
  if (!config.ok) {
    console.error(
      `[owner-bootstrap] disabled (${config.reason}` +
        (config.missing.length > 0 ? `: ${config.missing.join(", ")}` : "") +
        ")",
    );
    return notFound();
  }

  /* 2. Database handle (server env provides DATABASE_URL / DATABASE_AUTH_TOKEN). */
  let db: ReturnType<typeof getDatabase>;
  try {
    db = getDatabase();
  } catch (error) {
    console.error(
      "[owner-bootstrap] database unavailable:",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }

  /* 3. Rate limit BEFORE any secret handling, so probing is bounded. */
  const limit = await enforceOwnerBootstrapRateLimit(
    db,
    clientIp(request),
    Date.now(),
  );
  if (!limit.ok) {
    return NextResponse.json(
      { error: "rate_limited", message: "Too many bootstrap attempts. Try again later." },
      {
        status: 429,
        headers: { "retry-after": String(limit.retryAfterSeconds) },
      },
    );
  }

  /* 4. Constant-time secret check. Failures are silent (no audit row, no
   * information leak) — the rate limiter owns the visibility of probes. */
  const provided = request.headers.get(SECRET_HEADER) ?? "";
  if (!provided || !bootstrapSecretMatches(provided, config.config.secret)) {
    return NextResponse.json(
      { error: "invalid_bootstrap_secret" },
      { status: 401 },
    );
  }

  /* 5. Authorized: run the precondition battery + scoped promotion. */
  try {
    const outcome = await runOwnerBootstrap(db, {
      ownerEmail: config.config.ownerEmail,
      ownerPhone: config.config.ownerPhone,
    });

    switch (outcome.status) {
      case "promoted":
        return NextResponse.json(
          { status: "promoted", role: "owner", email: outcome.maskedEmail },
          { status: 200 },
        );
      case "already_owner":
        return NextResponse.json(
          { status: "already_owner", disabled: true },
          { status: 200 },
        );
      case "disabled":
        return NextResponse.json(
          {
            error: "bootstrap_disabled",
            message:
              "Owner bootstrap already completed once and is permanently disabled.",
            disabled: true,
          },
          { status: 409 },
        );
      case "refused":
        return NextResponse.json(
          { error: outcome.reason, message: REFUSAL_MESSAGES[outcome.reason] },
          { status: REFUSAL_STATUS[outcome.reason] },
        );
    }
  } catch (error) {
    console.error(
      "[owner-bootstrap] run failed:",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
}
