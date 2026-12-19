import Image, { type StaticImageData } from "next/image";

import eraImage from "@/public/robots/era.webp";
import qubiImage from "@/public/robots/qubi.webp";
import { PreorderDialog } from "@/components/home/preorder-dialog";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { RobotId } from "@/lib/site";
import { CONTACT_EMAIL, ROBOTS } from "@/lib/site";

const ROBOT_IMAGES: Record<RobotId, StaticImageData> = {
  qubi: qubiImage,
  era: eraImage,
};

const ROBOT_ALTS = {
  qubi: (dict: Dictionary) => dict.home.showcase.altQubi,
  era: (dict: Dictionary) => dict.home.showcase.altEra,
} as const;

/**
 * QUBI: blue–purple, ERA: violet–pink. Provisional D8 values; used only
 * here (featured zone), everything else stays neutral black/white.
 */
const ROBOT_GLOWS: Record<RobotId, string> = {
  qubi: "var(--gradient-featured-blue-purple)",
  era: "var(--gradient-featured-violet-pink)",
};

/**
 * W2 robot showcase: one quiet section label, then two alternating,
 * image-led presentations (QUBI + ERA per D7). Each shows the robot name,
 * a price state and a pre-order button. No specs, availability or dates —
 * nothing is announced by the Owner yet.
 */
export function RobotShowcase({
  locale,
  dict,
}: {
  locale: Locale;
  dict: Dictionary;
}) {
  return (
    <section id="robots" className="mx-auto max-w-6xl scroll-mt-16 px-6 pb-24">
      <p className="font-display text-xs font-medium uppercase tracking-[0.4em] text-neutral-400 dark:text-neutral-500">
        {dict.home.showcase.label}
      </p>

      <div className="mt-16 space-y-24 sm:mt-20">
        {ROBOTS.map((robot, index) => {
          const flipped = index % 2 === 1;

          return (
            <article
              key={robot.id}
              className="grid items-center gap-10 md:grid-cols-2 md:gap-16"
            >
              <div className={`relative ${flipped ? "md:order-2" : ""}`}>
                <div
                  aria-hidden="true"
                  className="absolute inset-x-10 top-6 bottom-10 rounded-full opacity-15 blur-3xl dark:opacity-20"
                  style={{ background: ROBOT_GLOWS[robot.id] }}
                />
                <Image
                  src={ROBOT_IMAGES[robot.id]}
                  alt={ROBOT_ALTS[robot.id](dict)}
                  sizes="(min-width: 768px) 50vw, 100vw"
                  className="relative w-full rounded-3xl border border-neutral-200 object-cover dark:border-neutral-800"
                />
                <p className="mt-3 text-center text-xs text-neutral-400 dark:text-neutral-500">
                  {dict.home.showcase.conceptNote}
                </p>
              </div>

              <div className={flipped ? "md:order-1" : ""}>
                <p className="font-display text-sm text-neutral-400 dark:text-neutral-500">
                  {String(index + 1).padStart(2, "0")}
                </p>
                <h2 className="mt-2 font-display text-4xl font-light tracking-tight sm:text-5xl">
                  {robot.name}
                </h2>
                <p className="mt-3 text-base font-light text-neutral-500 dark:text-neutral-400">
                  {dict.home.showcase.lines[robot.id]}
                </p>

                <div className="mt-8">
                  {robot.price === null ? (
                    <a
                      href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(
                        `Price inquiry: ${robot.name}`,
                      )}`}
                      className="text-sm text-neutral-500 underline underline-offset-4 transition-colors hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
                    >
                      {dict.home.showcase.priceAsk}
                    </a>
                  ) : (
                    <p className="font-display text-2xl font-light tracking-tight">
                      {robot.price}
                    </p>
                  )}
                </div>

                <div className="mt-6">
                  <PreorderDialog robot={robot} locale={locale} dict={dict} />
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
