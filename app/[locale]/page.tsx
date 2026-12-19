import { ContactSection } from "@/components/home/contact-section";
import { Hero } from "@/components/home/hero";
import { RobotShowcase } from "@/components/home/robot-showcase";
import { defaultLocale, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

/**
 * W2 homepage: Hero → robot showcase (QUBI + ERA, pre-order) → contact.
 * No other sections on purpose — keep it minimal and premium.
 */
export default async function HomePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : defaultLocale;
  const dict = getDictionary(locale);

  return (
    <>
      <Hero locale={locale} dict={dict} />
      <RobotShowcase locale={locale} dict={dict} />
      <ContactSection dict={dict} />
    </>
  );
}
