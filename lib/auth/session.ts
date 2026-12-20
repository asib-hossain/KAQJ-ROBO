import { headers } from "next/headers";

import type { AuthSession } from "@/lib/auth";
import { getAuth } from "@/lib/auth";

/**
 * M1 — server-side session resolution for server components and route
 * handlers. Returns `null` when no valid session exists; every caller must
 * treat `null` as "deny" (fail-closed).
 *
 * Sessions are stored server-side (sessions table) and resolved fresh on
 * every call — expired or revoked rows simply fail to resolve.
 */
export async function getAuthSession(): Promise<AuthSession | null> {
  const requestHeaders = await headers();
  try {
    return await getAuth().api.getSession({ headers: requestHeaders });
  } catch {
    /* Fail-closed: any resolver error is treated as unauthenticated. */
    return null;
  }
}

/**
 * True when the deployment has Google OAuth enabled (D7). Used by auth UI to
 * render the Google button only where the flow actually works.
 */
export function isGoogleAuthEnabled(): boolean {
  return process.env.ENABLE_GOOGLE_OAUTH === "true";
}
