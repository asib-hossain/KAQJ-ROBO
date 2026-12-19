import { AdminWorkspace } from "@/components/portal/admin-workspace";
import { defaultLocale, isLocale, type Locale } from "@/i18n/config";

export const metadata = {
  title: "Owner Admin",
  robots: { index: false, follow: false },
};

export default async function AdminPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : defaultLocale;

  return <AdminWorkspace locale={locale} />;
}
