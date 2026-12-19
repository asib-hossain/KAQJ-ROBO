import type { Dictionary } from "@/i18n/dictionaries";
import { CONTACT_EMAIL } from "@/lib/site";

/**
 * W2 contact section (D4): one label, one line, the approved email as a
 * large, quiet link. No form, no cards — the mailto interaction is real.
 */
export function ContactSection({ dict }: { dict: Dictionary }) {
  return (
    <section
      id="contact"
      className="border-t border-neutral-200/70 dark:border-neutral-800/70"
    >
      <div className="mx-auto max-w-6xl px-6 py-24 text-center">
        <p className="font-display text-xs font-medium uppercase tracking-[0.4em] text-neutral-400 dark:text-neutral-500">
          {dict.home.contact.label}
        </p>
        <p className="mt-5 text-sm font-light text-neutral-500 dark:text-neutral-400">
          {dict.home.contact.line}
        </p>
        <a
          href={`mailto:${CONTACT_EMAIL}`}
          className="mt-8 inline-block font-display text-2xl font-light tracking-tight underline-offset-8 transition-colors hover:underline sm:text-3xl"
        >
          {CONTACT_EMAIL}
        </a>
      </div>
    </section>
  );
}
