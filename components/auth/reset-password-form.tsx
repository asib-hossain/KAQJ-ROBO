"use client";

import { useState } from "react";

import { useRouter } from "next/navigation";

import { AuthInput, AuthSubmit, FormAlert } from "@/components/auth/auth-card";
import { authClient } from "@/lib/auth-client";
import type { Dictionary } from "@/i18n/dictionaries";

/**
 * M1 — password reset (plan flow F5/T08). The token comes from the emailed
 * link and is validated server-side; tokens are single-use and expiring.
 * Successful reset revokes every existing session immediately
 * (revokeSessionsOnPasswordReset).
 */
export function ResetPasswordForm({
  locale,
  t,
  token,
}: {
  locale: "bn" | "en";
  t: Dictionary["auth"];
  token: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [mismatch, setMismatch] = useState(false);
  const [errorKey, setErrorKey] = useState<"invalidLink" | "generic" | null>(null);
  const [done, setDone] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMismatch(false);
    setErrorKey(null);
    const form = new FormData(event.currentTarget);
    const newPassword = String(form.get("password") ?? "");
    const confirmPassword = String(form.get("confirmPassword") ?? "");
    if (newPassword !== confirmPassword) {
      setMismatch(true);
      setBusy(false);
      return;
    }
    try {
      const { error } = await authClient.resetPassword({
        newPassword,
        token,
      });
      if (error) {
        setErrorKey(error.status === 400 || error.status === 404 ? "invalidLink" : "generic");
        setBusy(false);
        return;
      }
      setDone(true);
      setBusy(false);
      router.replace(`/${locale}/login`);
      router.refresh();
    } catch {
      setErrorKey("generic");
      setBusy(false);
    }
  }

  if (!token) {
    return <FormAlert tone="error">{t.reset.invalidLink}</FormAlert>;
  }

  if (done) {
    return <FormAlert tone="info">{t.reset.done}</FormAlert>;
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <AuthInput label={t.reset.password} name="password" type="password" autoComplete="new-password" required />
      <AuthInput label={t.reset.confirmPassword} name="confirmPassword" type="password" autoComplete="new-password" required />
      {mismatch ? <FormAlert tone="error">{t.errors.password_mismatch}</FormAlert> : null}
      {errorKey ? <FormAlert tone="error">{errorKey === "invalidLink" ? t.reset.invalidLink : t.errors.generic}</FormAlert> : null}
      <AuthSubmit label={t.reset.submit} busy={busy} />
    </form>
  );
}
