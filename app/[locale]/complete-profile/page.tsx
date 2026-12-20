import { AuthCard } from "@/components/auth/auth-card";
import { CompleteProfileForm } from "@/components/auth/complete-profile-form";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { resolveCustomerDecision } from "@/lib/auth/authorize";
import { defaultLocale, isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

export const metadata: Metadata = {
  title: "Complete profile",
  robots: { index: false, follow: false },
};

/**
 * M1 — profile completion page (Owner Section 4). Google first-time
 * customers land here until the mandatory phone number is collected.
 * Email/password customers never see it: their phone was validated at
 * registration.
 */
export default async function CompleteProfilePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : defaultLocale;

  const decision = await resolveCustomerDecision();
  if (!decision.allow) {
    redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/complete-profile`)}`);
  }
  if (decision.allow && decision.phone) {
    /* Profile already complete. */
    redirect(`/${locale}/dashboard`);
  }

  const dict = getDictionary(locale);

  return (
    <AuthCard title={dict.auth.completeProfile.title} subtitle={dict.auth.completeProfile.subtitle} locale={locale}>
      <CompleteProfileForm
        locale={locale}
        t={dict.auth}
        needsName={!decision.allow ? false : decision.name.length === 0}
      />
    </AuthCard>
  );
}
