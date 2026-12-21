"use client";

import { emailOTPClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

/**
 * M1 — Better Auth client. Points at the same-origin /api/auth handler, so
 * no base URL (and no public environment variable) is needed. All session
 * and credential state stays in HttpOnly cookies; nothing sensitive is
 * exposed to the client bundle.
 *
 * The email-otp client plugin exposes `authClient.emailOtp.verifyEmail` for
 * the 6-digit verification code path; it refreshes the session atom when a
 * code verifies (auto sign-in parity with the link flow).
 */
export const authClient = createAuthClient({
  plugins: [emailOTPClient()],
});

/** Re-exported hooks used by the auth forms. */
export const { signIn, signUp, signOut } = authClient;
