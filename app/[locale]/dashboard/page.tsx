import { AccessDenied } from "@/components/auth/access-denied";
import { LogoutButton } from "@/components/auth/logout-button";
import { CustomerDashboard } from "@/components/portal/customer-dashboard";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { resolveAuthenticatedUser, resolveCustomerDecision } from "@/lib/auth/authorize";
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
 * - the Owner → the Admin Console (Owner dashboard routing fix);
 * - incomplete profile (no phone) → profile completion (Owner Section 4);
 * - otherwise → render the dashboard plus an additive logout control.
 *
 * The Owner branch resolves the authoritative role from the DATABASE on
 * every request (resolveAuthenticatedUser re-reads users.role — never from
 * client input or cached session data) and is routing only, never
 * authorization: a failed/null resolution falls through to the customer
 * flow unchanged, and the /admin page re-guards server-side on its own.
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

  /* Owner routing fix: the authoritative role is re-read from the database
   * (resolveAuthenticatedUser — the same fail-closed helper every protected
   * surface uses). The Owner's console lives at /admin; a null resolution
   * falls through, so every customer behavior below is unchanged. */
  const authUser = await resolveAuthenticatedUser();
  if (authUser?.role === "owner") {
    redirect(`/${locale}/admin`);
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
