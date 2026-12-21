import { BrandName } from "@/components/brand-name";
import { RobotShowcase } from "@/components/home/robot-showcase";
import { defaultLocale, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

/**
 * W2 robots page: the same QUBI + ERA showcase as the homepage, without
 * the hero. Reuses the homepage section so nav links stay meaningful;
 * no separate product detail pages exist yet.
 */
export default async function RobotsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : defaultLocale;
  const dict = getDictionary(locale);

  return (
    <>
      <section className="mx-auto max-w-6xl px-6 pt-20 text-center">
        <p className="font-display text-xs font-medium uppercase tracking-[0.4em] text-neutral-400 dark:text-neutral-500">
          <BrandName />
        </p>
        <h1 className="mt-6 font-display text-4xl font-light tracking-tight sm:text-5xl">
          {dict.pages.robots.title}
        </h1>
        <p className="mt-4 text-base font-light text-neutral-500 dark:text-neutral-400">
          {dict.pages.robots.body}
        </p>
      </section>
      <div className="mt-20">
        <RobotShowcase locale={locale} dict={dict} />
      </div>
    </>
  );
}
