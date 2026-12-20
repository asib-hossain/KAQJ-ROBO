import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AuthCard } from "@/components/auth/auth-card";
import { RegisterForm } from "@/components/auth/register-form";
import { getAuthSession } from "@/lib/auth/session";
import { defaultLocale, isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

export const metadata: Metadata = {
  title: "Register",
  robots: { index: false, follow: false },
};

/**
 * M1 — registration page (plan flow F1; Owner Section 3). Public
 * registration always creates a customer account (server hook + database
 * CHECK constraint); verification email is dispatched by the server.
 */
export default async function RegisterPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : defaultLocale;

  const session = await getAuthSession();
  if (session?.user?.id) {
    redirect(`/${locale}/dashboard`);
  }

  const dict = getDictionary(locale);

  return (
    <AuthCard title={dict.auth.register.title} subtitle={dict.auth.register.subtitle} locale={locale}>
      <RegisterForm locale={locale} t={dict.auth} />
    </AuthCard>
  );
}
