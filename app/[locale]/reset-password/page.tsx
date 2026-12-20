import type { Metadata } from "next";

import { AuthCard } from "@/components/auth/auth-card";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { defaultLocale, isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

export const metadata: Metadata = {
  title: "Reset password",
  robots: { index: false, follow: false },
};

/**
 * M1 — password reset page (plan flow F5/T08). The token arrives from the
 * emailed link; validation, single-use consumption and session revocation
 * all happen server-side.
 */
export default async function ResetPasswordPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ token?: string }>;
}) {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : defaultLocale;
  const { token } = await searchParams;
  const dict = getDictionary(locale);

  return (
    <AuthCard title={dict.auth.reset.title} subtitle={dict.auth.reset.subtitle} locale={locale}>
      <ResetPasswordForm locale={locale} t={dict.auth} token={typeof token === "string" ? token : ""} />
    </AuthCard>
  );
}
