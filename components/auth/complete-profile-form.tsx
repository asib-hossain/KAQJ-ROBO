"use client";

import { useActionState, useEffect } from "react";

import { useRouter } from "next/navigation";

import { AuthInput, AuthSubmit, FormAlert } from "@/components/auth/auth-card";
import { completeProfileAction, type CompleteProfileState } from "@/app/[locale]/complete-profile/actions";
import type { Dictionary } from "@/i18n/dictionaries";

/**
 * M1 — profile completion form for Google first-time sign-ins. The server
 * action re-validates everything (session, phone format, uniqueness); this
 * form only mirrors the rules for fast feedback.
 */
export function CompleteProfileForm({
  locale,
  t,
  needsName,
}: {
  locale: "bn" | "en";
  t: Dictionary["auth"];
  needsName: boolean;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState<CompleteProfileState, FormData>(
    completeProfileAction,
    { ok: false },
  );

  useEffect(() => {
    if (state.ok) {
      router.replace(`/${locale}/dashboard`);
      router.refresh();
    }
  }, [state.ok, router, locale]);

  const errorKey =
    state.code
      ? (state.code as keyof Dictionary["auth"]["errors"])
      : null;

  return (
    <form action={formAction} className="space-y-4">
      {needsName ? (
        <AuthInput label={t.completeProfile.name} name="name" autoComplete="name" hint={t.completeProfile.nameHint} />
      ) : null}
      <AuthInput
        label={t.completeProfile.phone}
        name="phone"
        type="tel"
        autoComplete="tel"
        required
        hint={t.completeProfile.phoneHint}
        error={errorKey && errorKey.startsWith("phone") ? t.errors[errorKey] : undefined}
      />
      {errorKey && !errorKey.startsWith("phone") ? (
        <FormAlert tone="error">{t.errors[errorKey] ?? t.errors.generic}</FormAlert>
      ) : null}
      <AuthSubmit label={t.completeProfile.submit} busy={pending} />
    </form>
  );
}
