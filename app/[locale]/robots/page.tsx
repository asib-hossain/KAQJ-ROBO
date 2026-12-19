import { PagePlaceholder } from "@/components/page-placeholder";
import { defaultLocale, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

/** W1 route stub — replaced by the QUBI + ERA showcase in W2. */
export default async function RobotsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : defaultLocale;
  const dict = getDictionary(locale);

  return (
    <PagePlaceholder title={dict.pages.robots.title}>
      <p>{dict.pages.robots.body}</p>
    </PagePlaceholder>
  );
}
