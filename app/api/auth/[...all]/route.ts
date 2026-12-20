import { toNextJsHandler } from "better-auth/next-js";

import { getAuth } from "@/lib/auth";

/**
 * M1 — Better Auth catch-all route handler.
 *
 * Serves every auth endpoint: /api/auth/sign-up/email, /api/auth/sign-in/email,
 * /api/auth/sign-out, /api/auth/get-session, /api/auth/verify-email,
 * /api/auth/forget-password, /api/auth/reset-password, /api/auth/change-email,
 * /api/auth/send-verification-email and (when ENABLE_GOOGLE_OAUTH is set in
 * the environment) the Google OAuth flow at /api/auth/sign-in/social and
 * /api/auth/callback/google.
 *
 * CSRF/origin protection and rate limiting are enforced inside the handler by
 * Better Auth (trustedOrigins + database-backed rate limiting). The auth
 * instance (and its database connection) is created lazily on the first
 * request, mirroring db/index.ts — builds never need credentials.
 */
function handlers() {
  return toNextJsHandler(getAuth());
}

export async function GET(request: Request): Promise<Response> {
  return handlers().GET(request);
}

export async function POST(request: Request): Promise<Response> {
  return handlers().POST(request);
}

export const dynamic = "force-dynamic";
