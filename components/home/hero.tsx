import Image from "next/image";
import Link from "next/link";

import eraImage from "@/public/robots/era.webp";
import qubiImage from "@/public/robots/qubi.webp";
import { BrandName } from "@/components/brand-name";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";

/**
 * W2 hero: one kicker, one headline, one supporting line, two CTAs and a
 * large diptych of both robots (QUBI + ERA). Text stays minimal; the
 * visuals carry the page ("Show more. Say less."). The gradient glow
 * behind the images is the only decorative accent (provisional D8).
 * The two portraits are reused in the showcase below, so no extra
 * payload is shipped for the hero.
 */
export function Hero({ locale, dict }: { locale: Locale; dict: Dictionary }) {
  return (
    <section className="relative overflow-hidden">
      <div className="mx-auto max-w-6xl px-6 pt-20 text-center sm:pt-28">
        <p className="font-display text-xs font-medium uppercase tracking-[0.4em] text-neutral-400 dark:text-neutral-500">
          <BrandName />
        </p>
        <h1 className="mt-6 font-display text-5xl font-light leading-[1.05] tracking-tight sm:text-6xl md:text-7xl">
          {dict.hero.title}
        </h1>
        <p className="mx-auto mt-6 max-w-xl text-base font-light leading-relaxed text-neutral-500 dark:text-neutral-400 sm:text-lg">
          {dict.hero.subtitle}
        </p>
        <div className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link
            href="#robots"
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
      </div>

      <div className="relative mx-auto mt-14 max-w-6xl px-6 pb-20 sm:mt-16">
        <div
          aria-hidden="true"
          className="absolute inset-x-16 top-4 bottom-16 rounded-full opacity-20 blur-3xl dark:opacity-25"
          style={{ background: "var(--gradient-featured-blue-purple)" }}
        />
        <div className="relative grid grid-cols-2 gap-4 sm:gap-6">
          <Image
            src={qubiImage}
            alt={dict.home.showcase.altQubi}
            priority
            sizes="50vw"
            className="aspect-[4/5] w-full rounded-3xl border border-neutral-200 object-cover dark:border-neutral-800"
          />
          <Image
            src={eraImage}
            alt={dict.home.showcase.altEra}
            priority
            sizes="50vw"
            className="aspect-[4/5] w-full rounded-3xl border border-neutral-200 object-cover dark:border-neutral-800"
          />
        </div>
      </div>
    </section>
  );
}
