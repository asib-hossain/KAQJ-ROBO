import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AuthCard } from "@/components/auth/auth-card";
import { LoginForm } from "@/components/auth/login-form";
import { withBrand } from "@/components/brand-name";
import { isSafeRedirectPath } from "@/lib/auth/authorize";
import { getAuthSession, isGoogleAuthEnabled } from "@/lib/auth/session";
import { defaultLocale, isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

export const metadata: Metadata = {
  title: "Log in",
  robots: { index: false, follow: false },
};

/**
 * M1 — login page (plan flow F2). Locale is preserved; `next` is validated
 * as a same-origin path before use. Already-authenticated visitors go
 * straight to the dashboard.
 */
export default async function LoginPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ next?: string }>;
}) {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : defaultLocale;
  const { next } = await searchParams;

  const session = await getAuthSession();
  if (session?.user?.id) {
    redirect(`/${locale}/dashboard`);
  }

  const dict = getDictionary(locale);
  const nextPath = isSafeRedirectPath(next) ? (next as string) : undefined;

  return (
    <AuthCard title={dict.auth.login.title} subtitle={withBrand(dict.auth.login.subtitle)} locale={locale}>
      <LoginForm locale={locale} t={dict.auth} nextPath={nextPath} googleEnabled={isGoogleAuthEnabled()} />
    </AuthCard>
  );
}
