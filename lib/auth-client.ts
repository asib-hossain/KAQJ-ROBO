"use client";

import { createAuthClient } from "better-auth/react";

/**
 * M1 — Better Auth client. Points at the same-origin /api/auth handler, so
 * no base URL (and no public environment variable) is needed. All session
 * and credential state stays in HttpOnly cookies; nothing sensitive is
 * exposed to the client bundle.
 */
export const authClient = createAuthClient();

/** Re-exported hooks used by the auth forms. */
export const { signIn, signUp, signOut } = authClient;
