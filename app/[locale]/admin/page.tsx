import { AccessDenied } from "@/components/auth/access-denied";
import { LogoutButton } from "@/components/auth/logout-button";
import { AdminWorkspace } from "@/components/portal/admin-workspace";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { resolveWorkspaceViewer } from "@/lib/auth/authorize";
import { defaultLocale, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

export const metadata: Metadata = {
  title: "Admin Console",
  robots: { index: false, follow: false },
};

/**
 * Admin page guard (Admin Phase 2 — owner + permitted admins). Fail-closed:
 * - unauthenticated visitors are redirected to the locale login page;
 * - suspended accounts receive the same 403 treatment as before;
 * - customers are denied exactly as before (403 inside the site layout);
 * - the Owner reaches the full console (role re-read from the database on
 *   every request);
 * - an `admin` reaches the console only when the Owner has granted at least
 *   one permission — the set is resolved server-side and passed down for
 *   RENDERING only. Hiding UI is never treated as security: every panel API
 *   enforces the same permission independently through lib/api-owner-guard.ts.
 */
export default async function AdminPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : defaultLocale;
  const dict = getDictionary(locale);

  const viewer = await resolveWorkspaceViewer();
  if (!viewer.allow) {
    if (viewer.status === 401) {
      redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/admin`)}`);
    }
    return <AccessDenied locale={locale} dict={dict} reason={viewer.code === "account_suspended" ? "account_suspended" : "forbidden"} />;
  }

  /* Fail-closed default: a new admin with zero permissions sees nothing. */
  if (viewer.role === "admin" && viewer.permissions.length === 0) {
    return <AccessDenied locale={locale} dict={dict} reason="forbidden" />;
  }

  return (
    <div>
      <div className="mx-auto flex max-w-[1440px] items-center justify-end px-4 pt-6 sm:px-6 lg:px-8">
        <LogoutButton locale={locale} label={dict.auth.actions.logout} />
      </div>
      <AdminWorkspace
        locale={locale}
        viewer={{ role: viewer.role, permissions: viewer.permissions }}
      />
    </div>
  );
}
