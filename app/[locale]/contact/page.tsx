import { PagePlaceholder } from "@/components/page-placeholder";
import { defaultLocale, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { CONTACT_EMAIL } from "@/lib/site";

/** W1 route stub with the approved contact mechanism (D4: email link). */
export default async function ContactPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : defaultLocale;
  const dict = getDictionary(locale);

  return (
    <PagePlaceholder title={dict.pages.contact.title}>
      <p>{dict.pages.contact.body}</p>
      <p className="mt-8">
        <a
          href={`mailto:${CONTACT_EMAIL}`}
          className="inline-flex items-center rounded-full bg-neutral-900 px-6 py-2.5 text-sm font-medium text-white transition-colors hover:bg-neutral-700 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-300"
        >
          {CONTACT_EMAIL}
        </a>
      </p>
    </PagePlaceholder>
  );
}
