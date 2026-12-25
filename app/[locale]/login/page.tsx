import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AuthCard } from "@/components/auth/auth-card";
import { LoginForm } from "@/components/auth/login-form";
import { withBrand } from "@/components/brand-name";
import { getAuthSession, isGoogleAuthEnabled } from "@/lib/auth/session";
import { toSafeInternalDestination } from "@/lib/auth/paths";
import { defaultLocale, isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

export const metadata: Metadata = {
  title: "Log in",
  robots: { index: false, follow: false },
};

/**
 * M1 — login page (plan flow F2). Locale is preserved; `next` is validated
 * as a same-origin path and narrowed to the allowlist of real internal
 * destinations (lib/auth/paths.ts) before use, so a mistyped value such as
 * `/deshboard` can never become the post-login target — the form falls back
 * to the default dashboard instead.
 *
 * Already-authenticated visitors are routed by their resolved role (Owner
 * dashboard routing fix): the Owner's console lives at /admin, so an owner
 * is sent straight there while every other role keeps the customer
 * dashboard exactly as before. The role comes from the freshly resolved
 * server-side session (the resolution joins the current users row — no
 * role claim in any token); this is routing only, never authorization —
 * the target page re-guards server-side on every request.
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
    /* Owner routing fix: the Owner's console lives at /admin. The role is
     * read from the freshly resolved session (which Better Auth joins from
     * the current users row on every request) — never from client input.
     * Every other role (customer/admin) keeps the customer dashboard. */
    if (session.user.role === "owner") {
      redirect(`/${locale}/admin`);
    }
    redirect(`/${locale}/dashboard`);
  }

  const dict = getDictionary(locale);
  const nextPath = toSafeInternalDestination(next);

  return (
    <AuthCard title={dict.auth.login.title} subtitle={withBrand(dict.auth.login.subtitle)} locale={locale}>
      <LoginForm locale={locale} t={dict.auth} nextPath={nextPath} googleEnabled={isGoogleAuthEnabled()} />
    </AuthCard>
  );
}
