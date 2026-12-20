"use client";

import { useState } from "react";

import { AuthInput, AuthSubmit, FormAlert } from "@/components/auth/auth-card";
import { authClient } from "@/lib/auth-client";
import type { Dictionary } from "@/i18n/dictionaries";

/**
 * M1 — forgot password (plan flow F5). The response is uniform whether or
 * not the email exists (enumeration protection) — the same note is shown in
 * every case. Brevo delivers the expiring, single-use reset link (D2).
 */
export function ForgotPasswordForm({
  locale,
  t,
}: {
  locale: "bn" | "en";
  t: Dictionary["auth"];
}) {
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    const form = new FormData(event.currentTarget);
    try {
      await authClient.requestPasswordReset({
        email: String(form.get("email") ?? ""),
        redirectTo: `${window.location.origin}/${locale}/reset-password`,
      });
    } catch {
      /* Uniform response: swallow delivery details entirely. */
    } finally {
      setSent(true);
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <div className="space-y-4">
        <FormAlert tone="info">{t.forgot.sentNote}</FormAlert>
        <p className="text-sm">
          <a href={`/${locale}/login`} className="font-medium underline-offset-4 hover:underline">
            {t.forgot.backToLogin}
          </a>
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <AuthInput label={t.forgot.email} name="email" type="email" autoComplete="email" required />
      <AuthSubmit label={t.forgot.submit} busy={busy} />
      <p className="text-sm">
        <a href={`/${locale}/login`} className="text-neutral-500 underline-offset-4 hover:text-neutral-800 hover:underline dark:text-neutral-400 dark:hover:text-neutral-200">
          {t.forgot.backToLogin}
        </a>
      </p>
    </form>
  );
}
