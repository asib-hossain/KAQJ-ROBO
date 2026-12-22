"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { BrandName } from "@/components/brand-name";
import { LanguageSwitcher } from "@/components/language-switcher";
import { ThemeToggle } from "@/components/theme-toggle";

/**
 * Sticky, minimal navbar: wordmark, four nav links, theme toggle,
 * language switcher, auth entry points (Log in link + Register pill) and a
 * mobile menu. No logo asset required in W1 —
 * the wordmark is typographic.
 *
 * Auth entries (Owner request): on desktop they sit in the action area right
 * after the LanguageSwitcher — a quiet text link and a filled pill built from
 * the existing neutral tokens (same family as the hero CTAs, scaled down).
 * On mobile they are hidden from the action area (`hidden md:inline-flex`)
 * and repeated inside the existing hamburger menu, so the responsive
 * behaviour of the navbar is unchanged.
 */
export function Navbar({ locale, dict }: { locale: Locale; dict: Dictionary }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  const links = [
    { href: `/${locale}/robots`, label: dict.nav.robots },
    { href: `/${locale}/technology`, label: dict.nav.technology },
    { href: `/${locale}/about`, label: dict.nav.about },
    { href: `/${locale}/contact`, label: dict.nav.contact },
  ];

  return (
    <header className="sticky top-0 z-50 border-b border-neutral-200/70 bg-white/85 backdrop-blur dark:border-neutral-800/70 dark:bg-neutral-950/85">
      <nav className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
        <Link
          href={`/${locale}`}
          className="font-display text-lg tracking-tight"
          onClick={() => setOpen(false)}
        >
          <BrandName variant="wordmark" />
        </Link>

        <div className="hidden items-center gap-8 md:flex">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={`text-sm transition-colors ${
                pathname === link.href
                  ? "text-neutral-900 dark:text-neutral-100"
                  : "text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
              }`}
            >
              {link.label}
            </Link>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <ThemeToggle label={dict.a11y.themeToggle} />
          <LanguageSwitcher locale={locale} label={dict.a11y.languageSwitch} />
          <Link
            href={`/${locale}/login`}
            className="hidden rounded-full px-3 py-1.5 text-sm text-neutral-500 transition-colors hover:text-neutral-900 md:inline-flex dark:text-neutral-400 dark:hover:text-neutral-100"
          >
            {dict.nav.login}
          </Link>
          <Link
            href={`/${locale}/register`}
            className="hidden rounded-full bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-neutral-700 md:inline-flex dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-300"
          >
            {dict.nav.register}
          </Link>
          <button
            type="button"
            aria-label={open ? dict.a11y.closeMenu : dict.a11y.openMenu}
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full text-neutral-500 md:hidden dark:text-neutral-400"
          >
            {open ? (
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                className="size-5"
              >
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            ) : (
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                className="size-5"
              >
                <path d="M4 8h16M4 16h16" />
              </svg>
            )}
          </button>
        </div>
      </nav>

      {open ? (
        <div className="border-t border-neutral-200/70 px-6 pb-4 pt-2 md:hidden dark:border-neutral-800/70">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              onClick={() => setOpen(false)}
              className="block py-2.5 text-sm text-neutral-600 dark:text-neutral-300"
            >
              {link.label}
            </Link>
          ))}
          <div className="mt-2 flex items-center justify-between gap-3 border-t border-neutral-200/70 pt-2 dark:border-neutral-800/70">
            <Link
              href={`/${locale}/login`}
              onClick={() => setOpen(false)}
              className="py-2.5 text-sm text-neutral-600 dark:text-neutral-300"
            >
              {dict.nav.login}
            </Link>
            <Link
              href={`/${locale}/register`}
              onClick={() => setOpen(false)}
              className="inline-flex items-center justify-center rounded-full bg-neutral-900 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-neutral-700 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-300"
            >
              {dict.nav.register}
            </Link>
          </div>
        </div>
      ) : null}
    </header>
  );
}
