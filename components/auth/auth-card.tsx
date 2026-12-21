import type { ReactNode } from "react";

import Link from "next/link";

import type { Dictionary } from "@/i18n/dictionaries";
import { BrandName } from "@/components/brand-name";

/**
 * M1 — shared shell for auth pages. Minimal, consistent with the existing
 * neutral portal styling; public pages are not touched.
 */
export function AuthCard({
  title,
  subtitle,
  children,
  footer,
  locale,
}: {
  title: string;
  /** String or `withBrand(...)` output so inline brand mentions get the Mina wordmark. */
  subtitle: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  locale: string;
}) {
  return (
    <main className="min-h-[calc(100vh-4rem)] bg-neutral-50 px-4 py-10 text-neutral-950 dark:bg-neutral-950 dark:text-white sm:px-6">
      <div className="mx-auto w-full max-w-md">
        <div className="rounded-3xl border border-neutral-200 bg-white p-6 dark:border-neutral-800 dark:bg-neutral-900/60 sm:p-8">
          <p className="mb-2 text-[11px] font-semibold tracking-[.24em] text-neutral-500">
            <BrandName />
          </p>
          <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">
            {title}
          </h1>
          <p className="mt-2 text-sm leading-6 text-neutral-500 dark:text-neutral-400">
            {subtitle}
          </p>
          <div className="mt-6">{children}</div>
          {footer ? (
            <div className="mt-6 text-sm text-neutral-500 dark:text-neutral-400">
              {footer}
            </div>
          ) : null}
        </div>
        <p className="mt-4 text-center text-xs text-neutral-400">
          <Link href={`/${locale}`} className="hover:text-neutral-600 dark:hover:text-neutral-300">
            ← <BrandName />
          </Link>
        </p>
      </div>
    </main>
  );
}

export function AuthInput({
  label,
  type = "text",
  name,
  autoComplete,
  hint,
  error,
  required,
}: {
  label: string;
  type?: string;
  name: string;
  autoComplete?: string;
  hint?: string;
  error?: string;
  required?: boolean;
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-xs text-neutral-500">
        {label}
        {required ? <span aria-hidden="true"> *</span> : null}
      </span>
      <input
        name={name}
        type={type}
        autoComplete={autoComplete}
        required={required}
        aria-invalid={error ? true : undefined}
        className={`w-full rounded-xl border bg-transparent px-4 py-3 text-sm outline-none transition ${
          error
            ? "border-red-400 focus:border-red-500"
            : "border-neutral-200 focus:border-neutral-500 dark:border-neutral-700"
        }`}
      />
      {hint && !error ? (
        <span className="mt-1.5 block text-xs text-neutral-400">{hint}</span>
      ) : null}
      {error ? (
        <span role="alert" className="mt-1.5 block text-xs text-red-500">
          {error}
        </span>
      ) : null}
    </label>
  );
}

export function AuthSubmit({ label, busy }: { label: string; busy?: boolean }) {
  return (
    <button
      type="submit"
      disabled={busy}
      className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-neutral-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
    >
      {busy ? "…" : label}
    </button>
  );
}

export function FormAlert({ tone, children }: { tone: "error" | "info"; children: ReactNode }) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={`rounded-xl px-4 py-3 text-xs leading-5 ${
        tone === "error"
          ? "bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400"
          : "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300"
      }`}
    >
      {children}
    </p>
  );
}

/** Maps a Better Auth error to a dictionary message key. */
export function authErrorKey(code: string | undefined, status: number | undefined): keyof Dictionary["auth"]["errors"] {
  if (status === 429) return "rate_limited";
  switch (code) {
    case "INVALID_EMAIL_OR_PASSWORD":
    case "invalid_email_or_password":
      return "invalid_credentials";
    case "EMAIL_NOT_VERIFIED":
    case "email_not_verified":
      return "email_not_verified";
    case "OTP_EXPIRED":
    case "otp_expired":
      return "code_expired";
    case "TOO_MANY_ATTEMPTS":
    case "too_many_attempts":
      return "code_locked";
    case "INVALID_OTP":
    case "invalid_otp":
      return "code_invalid";
    case "registration_failed":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
    case "user_already_exists":
      return "registration_failed";
    case "validation_failed":
      return "validation_failed";
    case "phone_invalid":
      return "phone_invalid";
    case "phone_in_use":
      return "phone_in_use";
    default:
      return "generic";
  }
}
