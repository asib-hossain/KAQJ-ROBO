import { withBrand } from "@/components/brand-name";
import { PagePlaceholder } from "@/components/page-placeholder";
import { defaultLocale, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

/** W1 route stub — replaced by the About page in W3. */
export default async function AboutPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : defaultLocale;
  const dict = getDictionary(locale);

  return (
    <PagePlaceholder title={dict.pages.about.title}>
      <p>{withBrand(dict.pages.about.body)}</p>
    </PagePlaceholder>
  );
}
