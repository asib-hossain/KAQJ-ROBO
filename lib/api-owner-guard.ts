import { NextResponse } from "next/server";

/**
 * Owner-operation guard for protected API routes.
 *
 * Authentication is deliberately NOT implemented in this milestone. Until a
 * real authentication provider is connected (a later milestone; never a
 * hand-rolled credential scheme), this guard denies EVERY request so that no
 * unauthenticated read/write path is ever exposed in a deployed build.
 *
 * When the auth milestone lands, resolve the session here and return `null`
 * for authenticated owner users — the route files will not need changes.
 */
export async function requireOwner(): Promise<NextResponse | null> {
  return NextResponse.json(
    {
      error: "authentication_not_configured",
      message:
        "Owner authentication is not connected yet. This endpoint stays disabled until the auth milestone ships.",
    },
    { status: 401 },
  );
}
