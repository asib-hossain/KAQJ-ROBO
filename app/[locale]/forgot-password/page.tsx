import type { Metadata } from "next";

import { AuthCard } from "@/components/auth/auth-card";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { defaultLocale, isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

export const metadata: Metadata = {
  title: "Forgot password",
  robots: { index: false, follow: false },
};

/**
 * M1 — forgot password page (plan flow F5). Uniform response regardless of
 * account existence; Brevo delivers the expiring single-use reset link (D2).
 */
export default async function ForgotPasswordPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : defaultLocale;
  const dict = getDictionary(locale);

  return (
    <AuthCard title={dict.auth.forgot.title} subtitle={dict.auth.forgot.subtitle} locale={locale}>
      <ForgotPasswordForm locale={locale} t={dict.auth} />
    </AuthCard>
  );
}
