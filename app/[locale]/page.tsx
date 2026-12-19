import Link from "next/link";

import { defaultLocale, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

/**
 * W1 homepage stub — typography-led hero placeholder.
 * W2 replaces this with the full homepage (Hero, robot showcase, featured
 * gradient cards). Copy here is provisional.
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
    <section className="flex min-h-[calc(100vh-4rem)] flex-col items-center justify-center px-6 py-24 text-center">
      <p className="font-display text-xs font-medium uppercase tracking-[0.4em] text-neutral-400 dark:text-neutral-500">
        KAQJ ROBO
      </p>
      <h1 className="mt-6 max-w-3xl font-display text-5xl font-light leading-[1.05] tracking-tight sm:text-6xl md:text-7xl">
        {dict.hero.title}
      </h1>
      <p className="mt-6 max-w-xl text-base font-light leading-relaxed text-neutral-500 dark:text-neutral-400 sm:text-lg">
        {dict.hero.subtitle}
      </p>
      <div className="mt-10 flex flex-col items-center gap-3 sm:flex-row">
        <Link
          href={`/${locale}/robots`}
          className="rounded-full bg-neutral-900 px-7 py-3 text-sm font-medium text-white transition-colors hover:bg-neutral-700 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-300"
        >
          {dict.hero.ctaPrimary}
        </Link>
        <Link
          href={`/${locale}/contact`}
          className="rounded-full border border-neutral-300 px-7 py-3 text-sm font-medium text-neutral-700 transition-colors hover:border-neutral-900 dark:border-neutral-700 dark:text-neutral-300 dark:hover:border-neutral-100"
        >
          {dict.hero.ctaSecondary}
        </Link>
      </div>
      {/* Featured gradient accent — PROVISIONAL per D8 (finalize in design review). */}
      <div
        aria-hidden="true"
        className="mt-16 h-px w-24 rounded-full"
        style={{ background: "var(--gradient-featured-blue-purple)" }}
      />
    </section>
  );
}
