import { CustomerDashboard } from "@/components/portal/customer-dashboard";
import { defaultLocale, isLocale, type Locale } from "@/i18n/config";

export const metadata = {
  title: "Robot Dashboard",
  robots: { index: false, follow: false },
};

export default async function DashboardPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : defaultLocale;

  return <CustomerDashboard locale={locale} />;
}
