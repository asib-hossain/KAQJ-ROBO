import type { Dictionary } from "@/i18n/dictionaries";
import { CONTACT_EMAIL } from "@/lib/site";

/**
 * Minimal footer: wordmark, copyright and the contact email link (D4).
 */
export function Footer({ dict }: { dict: Dictionary }) {
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-neutral-200/70 dark:border-neutral-800/70">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-6 py-10 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-display text-sm tracking-tight">
            <span className="font-semibold">KAQJ</span>
            <span className="font-light text-neutral-400 dark:text-neutral-500">
              {" "}
              ROBO
            </span>
          </p>
          <p className="mt-1 text-xs text-neutral-400 dark:text-neutral-500">
            © {year} KAQJ ROBO. {dict.footer.rights}
          </p>
        </div>
        <a
          href={`mailto:${CONTACT_EMAIL}`}
          className="text-sm text-neutral-500 transition-colors hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
        >
          {CONTACT_EMAIL}
        </a>
      </div>
    </footer>
  );
}
