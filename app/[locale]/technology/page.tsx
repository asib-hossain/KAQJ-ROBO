import { withBrand } from "@/components/brand-name";
import { PagePlaceholder } from "@/components/page-placeholder";
import { defaultLocale, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

/** W1 route stub — replaced by the Technology page in W3. */
export default async function TechnologyPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : defaultLocale;
  const dict = getDictionary(locale);

  return (
    <PagePlaceholder title={dict.pages.technology.title}>
      <p>{withBrand(dict.pages.technology.body)}</p>
    </PagePlaceholder>
  );
}
