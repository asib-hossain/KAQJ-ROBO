"use client";

import { useState } from "react";

import { useRouter } from "next/navigation";

import { AuthInput, AuthSubmit, FormAlert, authErrorKey } from "@/components/auth/auth-card";
import { authClient } from "@/lib/auth-client";
import { isSafeRedirectPath } from "@/lib/auth/paths";
import type { Dictionary } from "@/i18n/dictionaries";

/** Better Auth error codes returned when sign-in is blocked for an
 * unverified account (FORBIDDEN EMAIL_NOT_VERIFIED — no session exists). */
const EMAIL_NOT_VERIFIED_CODES = new Set(["EMAIL_NOT_VERIFIED", "email_not_verified"]);

/**
 * M1 — email/password login (plan flow F2). The `next` parameter is
 * validated server-side (same-origin path only) before being used as the
 * post-login callback; locale is carried in the path itself.
 *
 * OTP-only policy — unverified login (Owner requirement 3): a user who
 * registered but never entered the code is NOT turned away with an error.
 * better-auth's `emailVerification.sendOnSignIn` validates the password and,
 * for an unverified account, dispatches a fresh 6-digit code server-side and
 * rejects the sign-in with EMAIL_NOT_VERIFIED before any session is created.
 * This form catches that exact error and routes the customer straight to the
 * OTP verification page (email prefilled, required bilingual notice shown,
 * intended destination carried in `next` for after the code verifies).
 * Repeated attempts stay bounded by the server's sign-in rate limit.
 */
export function LoginForm({
  locale,
  t,
  nextPath,
  googleEnabled,
}: {
  locale: "bn" | "en";
  t: Dictionary["auth"];
  nextPath?: string;
  googleEnabled: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [errorKey, setErrorKey] = useState<keyof Dictionary["auth"]["errors"] | null>(null);
  const [googleNotice, setGoogleNotice] = useState(false);

  const callbackURL = `/${locale}${isSafeRedirectPath(nextPath) ? nextPath : "/dashboard"}`;

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setErrorKey(null);
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "");
    try {
      const { error } = await authClient.signIn.email({
        email,
        password: String(form.get("password") ?? ""),
        callbackURL,
      });
      if (error) {
        /* Unverified account: the server already sent a fresh 6-digit code
         * (password was correct); the customer continues on the code page.
         * No session cookie exists — dashboard access stays impossible. */
        if (EMAIL_NOT_VERIFIED_CODES.has(error.code ?? "")) {
          const params = new URLSearchParams({ email, reason: "unverified-login" });
          if (isSafeRedirectPath(nextPath)) params.set("next", nextPath as string);
          router.push(`/${locale}/verify-email?${params.toString()}`);
          return;
        }
        setErrorKey(authErrorKey(error.code, error.status));
        return;
      }
      /* Session cookie set server-side; navigate to the validated target. */
      router.replace(callbackURL);
      router.refresh();
    } catch {
      setErrorKey("generic");
    } finally {
      setBusy(false);
    }
  }

  function onGoogle() {
    if (!googleEnabled) {
      setGoogleNotice(true);
      return;
    }
    void authClient.signIn.social({ provider: "google", callbackURL });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <AuthInput label={t.login.email} name="email" type="email" autoComplete="email" required />
      <AuthInput label={t.login.password} name="password" type="password" autoComplete="current-password" required />
      {errorKey ? <FormAlert tone="error">{t.errors[errorKey]}</FormAlert> : null}
      {googleNotice ? <FormAlert tone="error">{t.errors.google_unavailable}</FormAlert> : null}
      <AuthSubmit label={t.login.submit} busy={busy} />
      <div className="flex items-center justify-between text-sm">
        <a
          href={`/${locale}/forgot-password`}
          className="text-neutral-500 underline-offset-4 hover:text-neutral-800 hover:underline dark:text-neutral-400 dark:hover:text-neutral-200"
        >
          {t.login.forgot}
        </a>
        <span>
          {t.login.noAccount}{" "}
          <a href={`/${locale}/register`} className="font-medium underline-offset-4 hover:underline">
            {t.login.registerLink}
          </a>
        </span>
      </div>
      <button
        type="button"
        onClick={onGoogle}
        className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-neutral-200 px-5 py-3 text-sm font-medium transition hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4">
          <path
            fill="currentColor"
            d="M12 2C6.48 2 2 6.48 2 12c0 4.41 2.87 8.14 6.84 9.49.99.18 1.36-.43 1.36-.95v-3.31c-2.78.6-3.37-1.34-3.37-1.34-.45-1.16-1.11-1.47-1.11-1.47-.91-.62.01-.6.01-.6 1 .07 1.53 1.03 1.53 1.03.9 1.53 2.34 1.09 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.55-1.11-4.55-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.64 0 0 .84-.27 2.75 1.02.8-.22 1.65-.33 2.5-.33s1.7.11 2.5.33c1.91-1.29 2.75-1.02 2.75-1.02.55 1.37.2 2.39.1 2.64.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.68-4.57 4.93.36.31.68.92.68 1.85v2.75c0 .52.36 1.14 1.37.95C19.14 20.13 22 16.4 22 12c0-5.52-4.48-10-10-10Z"
          />
        </svg>
        {t.login.google}
      </button>
    </form>
  );
}
