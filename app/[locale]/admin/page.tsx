import { AccessDenied } from "@/components/auth/access-denied";
import { LogoutButton } from "@/components/auth/logout-button";
import { AdminWorkspace } from "@/components/portal/admin-workspace";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { resolveOwnerDecision } from "@/lib/auth/authorize";
import { defaultLocale, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

export const metadata: Metadata = {
  title: "Owner Admin",
  robots: { index: false, follow: false },
};

/**
 * M1 — admin page guard (plan Section 7.2, flows T11/T12). Fail-closed:
 * - unauthenticated visitors are redirected to the locale login page;
 * - authenticated customers receive a 403 rendered inside the site layout;
 * - suspended accounts receive the same 403 treatment;
 * - only an authenticated `owner` (role re-read from the database on every
 *   request) reaches the AdminWorkspace component, which is unchanged.
 *
 * The /admin APIs enforce the same resolution independently through
 * lib/api-owner-guard.ts — hiding UI is never treated as security.
 */
export default async function AdminPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : defaultLocale;
  const dict = getDictionary(locale);

  const decision = await resolveOwnerDecision();
  if (!decision.allow) {
    if (decision.status === 401) {
      redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/admin`)}`);
    }
    return <AccessDenied locale={locale} dict={dict} reason={decision.code === "account_suspended" ? "account_suspended" : "forbidden"} />;
  }

  return (
    <div>
      <div className="mx-auto flex max-w-[1440px] items-center justify-end px-4 pt-6 sm:px-6 lg:px-8">
        <LogoutButton locale={locale} label={dict.auth.actions.logout} />
      </div>
      <AdminWorkspace locale={locale} />
    </div>
  );
}
