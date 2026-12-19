export const locales = ["bn", "en"] as const;

export type Locale = (typeof locales)[number];

/** D1 (Owner decision): Bengali is the default language. */
export const defaultLocale: Locale = "bn";

export function isLocale(value: string): value is Locale {
  return (locales as readonly string[]).includes(value);
}
