"use client";

import { useState } from "react";

import { useRouter } from "next/navigation";

import { AuthInput, AuthSubmit, FormAlert, authErrorKey } from "@/components/auth/auth-card";
import { authClient } from "@/lib/auth-client";
import { validateRegistration } from "@/lib/auth/validation";
import type { Dictionary } from "@/i18n/dictionaries";

type FieldErrors = Partial<Record<"name" | "email" | "phone" | "password" | "confirmPassword", string>>;

/**
 * M1 — customer registration (plan flow F1; Owner Section 3). Collects full
 * name, email, phone, password + confirmation. Client-side validation is a
 * UX mirror only — the same rules are enforced server-side in the Better
 * Auth before-hook, so a crafted request gains nothing.
 *
 * Enumeration note: with email verification required, a duplicate email
 * returns the same "check your inbox" response as success, and a duplicate
 * phone returns the generic registration_failed message — neither response
 * reveals which emails or phones exist.
 */
export function RegisterForm({
  locale,
  t,
}: {
  locale: "bn" | "en";
  t: Dictionary["auth"];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formErrorKey, setFormErrorKey] = useState<keyof Dictionary["auth"]["errors"] | null>(null);
  const [checkEmail, setCheckEmail] = useState(false);
  const [submittedEmail, setSubmittedEmail] = useState("");

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setFieldErrors({});
    setFormErrorKey(null);
    const form = new FormData(event.currentTarget);
    const raw = {
      name: String(form.get("name") ?? ""),
      email: String(form.get("email") ?? ""),
      phone: String(form.get("phone") ?? ""),
      password: String(form.get("password") ?? ""),
      confirmPassword: String(form.get("confirmPassword") ?? ""),
    };

    const result = validateRegistration(raw);
    if (!result.ok) {
      setFieldErrors(result.errors as FieldErrors);
      setBusy(false);
      return;
    }
    setSubmittedEmail(result.email);

    /* confirmPassword travels in the payload for server-side validation (the
     * Better Auth before-hook validates and deletes it); it is never stored.
     * The typed client does not declare it, so the payload is widened. */
    const payload: Record<string, unknown> = {
      name: result.name,
      email: result.email,
      phone: result.phone,
      password: result.password,
      confirmPassword: raw.confirmPassword,
      callbackURL: `/${locale}/dashboard`,
    };

    try {
      const { error } = await authClient.signUp.email(
        payload as Parameters<typeof authClient.signUp.email>[0],
      );
      if (error) {
        setFormErrorKey(authErrorKey(error.code, error.status));
        setBusy(false);
        return;
      }
      /* Uniform for both new accounts and duplicate emails (enumeration
       * protection): the customer checks their inbox for the link. */
      setCheckEmail(true);
      setBusy(false);
      router.refresh();
    } catch {
      setFormErrorKey("generic");
      setBusy(false);
    }
  }

  if (checkEmail) {
    /* Uniform response for new and duplicate emails; the email carried in
     * the query is only a UX prefill for the code page — the code itself
     * goes to the inbox owner, never into any URL. */
    return (
      <div className="space-y-4">
        <FormAlert tone="info">{t.register.checkEmail}</FormAlert>
        <a
          href={`/${locale}/verify-email?email=${encodeURIComponent(submittedEmail)}`}
          className="inline-flex w-full items-center justify-center rounded-full border border-neutral-300 px-5 py-3 text-sm font-semibold text-neutral-800 transition hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-100 dark:hover:bg-neutral-800"
        >
          {t.register.verifyWithCode}
        </a>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <AuthInput label={t.register.name} name="name" autoComplete="name" required error={fieldErrors.name ? t.errors[fieldErrors.name as keyof Dictionary["auth"]["errors"]] : undefined} />
      <AuthInput label={t.register.email} name="email" type="email" autoComplete="email" required error={fieldErrors.email ? t.errors[fieldErrors.email as keyof Dictionary["auth"]["errors"]] : undefined} />
      <AuthInput label={t.register.phone} name="phone" type="tel" autoComplete="tel" required hint={t.register.phoneHint} error={fieldErrors.phone ? t.errors[fieldErrors.phone as keyof Dictionary["auth"]["errors"]] : undefined} />
      <AuthInput label={t.register.password} name="password" type="password" autoComplete="new-password" required hint={t.register.passwordHint} error={fieldErrors.password ? t.errors[fieldErrors.password as keyof Dictionary["auth"]["errors"]] : undefined} />
      <AuthInput label={t.register.confirmPassword} name="confirmPassword" type="password" autoComplete="new-password" required error={fieldErrors.confirmPassword ? t.errors[fieldErrors.confirmPassword as keyof Dictionary["auth"]["errors"]] : undefined} />
      {formErrorKey ? <FormAlert tone="error">{t.errors[formErrorKey]}</FormAlert> : null}
      <AuthSubmit label={t.register.submit} busy={busy} />
      <p className="text-sm text-neutral-500 dark:text-neutral-400">
        {t.register.haveAccount}{" "}
        <a href={`/${locale}/login`} className="font-medium underline-offset-4 hover:underline">
          {t.register.loginLink}
        </a>
      </p>
    </form>
  );
}
