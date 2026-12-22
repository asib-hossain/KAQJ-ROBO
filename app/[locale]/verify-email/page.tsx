import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AuthCard } from "@/components/auth/auth-card";
import { VerifyEmailForm } from "@/components/auth/verify-email-form";
import { getAuthSession } from "@/lib/auth/session";
import { toSafeInternalDestination } from "@/lib/auth/paths";
import { defaultLocale, isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

export const metadata: Metadata = {
  title: "Verify email",
  robots: { index: false, follow: false },
};

/**
 * 6-digit email verification code page — with the OTP-only policy this is
 * the SINGLE verification path for email/password accounts (the emailed
 * link is temporarily disabled). Reached by the automatic redirect after
 * registration or after a login attempt on an unverified account
 * (`reason=unverified-login` renders the required bilingual notice), or
 * directly at /{locale}/verify-email?email=….
 *
 * `next` carries the intended post-verification destination from the login
 * hand-off; it is validated as a same-origin path AND narrowed to the
 * allowlist of real internal destinations (lib/auth/paths.ts) here, and
 * re-validated in the form, so it can never bounce the user off-site — a
 * mistyped value such as `/deshboard` falls back to the default dashboard.
 */
export default async function VerifyEmailPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: raw } = await params;
  const query = await searchParams;
  const locale = isLocale(raw) ? raw : defaultLocale;

  const session = await getAuthSession();
  if (session?.user?.id) {
    redirect(`/${locale}/dashboard`);
  }

  const dict = getDictionary(locale);
  const emailParam = query.email;
  const initialEmail = typeof emailParam === "string" ? emailParam.slice(0, 254) : "";
  const nextParam = query.next;
  const nextPath = toSafeInternalDestination(typeof nextParam === "string" ? nextParam : undefined);
  const notice = query.reason === "unverified-login" ? ("unverified-login" as const) : null;

  return (
    <AuthCard title={dict.auth.verifyCode.title} subtitle={dict.auth.verifyCode.subtitle} locale={locale}>
      <VerifyEmailForm
        locale={locale}
        t={dict.auth}
        initialEmail={initialEmail}
        notice={notice}
        nextPath={nextPath}
      />
    </AuthCard>
  );
}
