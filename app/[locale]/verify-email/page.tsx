import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AuthCard } from "@/components/auth/auth-card";
import { VerifyEmailForm } from "@/components/auth/verify-email-form";
import { getAuthSession } from "@/lib/auth/session";
import { defaultLocale, isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

export const metadata: Metadata = {
  title: "Verify email",
  robots: { index: false, follow: false },
};

/**
 * 6-digit email verification code page — the second, equal path of the SAME
 * Better Auth verification system (the primary path stays the emailed
 * link). Reached from the post-registration "verify with code" action or
 * directly at /{locale}/verify-email?email=….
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

  return (
    <AuthCard title={dict.auth.verifyCode.title} subtitle={dict.auth.verifyCode.subtitle} locale={locale}>
      <VerifyEmailForm locale={locale} t={dict.auth} initialEmail={initialEmail} />
    </AuthCard>
  );
}
