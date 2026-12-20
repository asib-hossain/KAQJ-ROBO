import { AccessDenied } from "@/components/auth/access-denied";
import { LogoutButton } from "@/components/auth/logout-button";
import { CustomerDashboard } from "@/components/portal/customer-dashboard";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { resolveCustomerDecision } from "@/lib/auth/authorize";
import { defaultLocale, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

export const metadata: Metadata = {
  title: "Robot Dashboard",
  robots: { index: false, follow: false },
};

/**
 * M1 — protected customer route foundation (plan flows F6/F7). The existing
 * CustomerDashboard component is untouched; this server-side guard runs
 * before it on every request:
 * - unauthenticated → redirect to the locale login page with `next`;
 * - suspended account → 403 view;
 * - incomplete profile (no phone) → profile completion (Owner Section 4);
 * - otherwise → render the dashboard plus an additive logout control.
 *
 * Customer-to-customer data isolation (T09/T10) is enforced later at the
 * data layer (plan M4) — every query will be scoped by the session user id.
 */
export default async function DashboardPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : defaultLocale;
  const dict = getDictionary(locale);

  const decision = await resolveCustomerDecision();
  if (!decision.allow) {
    if (decision.status === 401) {
      redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/dashboard`)}`);
    }
    return <AccessDenied locale={locale} dict={dict} reason="account_suspended" />;
  }

  if (!decision.phone) {
    redirect(`/${locale}/complete-profile`);
  }

  return (
    <div>
      <div className="mx-auto flex max-w-7xl items-center justify-end px-4 pt-6 sm:px-6 lg:px-8">
        <span className="mr-3 text-xs text-neutral-500 dark:text-neutral-400">
          {decision.email}
        </span>
        <LogoutButton locale={locale} label={dict.auth.actions.logout} />
      </div>
      <CustomerDashboard locale={locale} />
    </div>
  );
}
