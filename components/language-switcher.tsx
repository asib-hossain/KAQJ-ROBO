"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { isLocale, type Locale } from "@/i18n/config";

/**
 * Locale toggle (D1: Bengali default). Swaps the first path segment and
 * keeps the rest of the route. Shows the target language label.
 */
export function LanguageSwitcher({
  locale,
  label,
}: {
  locale: Locale;
  label: string;
}) {
  const pathname = usePathname() ?? "/";
  const target: Locale = locale === "bn" ? "en" : "bn";

  const segments = pathname.split("/");
  if (segments.length > 1 && isLocale(segments[1])) {
    segments[1] = target;
  } else {
    segments.splice(1, 0, target);
  }

  return (
    <Link
      href={segments.join("/") || `/${target}`}
      aria-label={label}
      className="rounded-full border border-neutral-200 px-3 py-1.5 text-xs font-medium tracking-wide text-neutral-600 transition-colors hover:border-neutral-900 hover:text-neutral-900 dark:border-neutral-800 dark:text-neutral-300 dark:hover:border-neutral-100 dark:hover:text-neutral-100"
    >
      {locale === "bn" ? "EN" : "বাংলা"}
    </Link>
  );
}
