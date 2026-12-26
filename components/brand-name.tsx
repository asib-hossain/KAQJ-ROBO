import type { ReactNode } from "react";

import { BRAND_NAME } from "@/lib/brand";

/**
 * Shared brand-name component (Owner requirement: "Global Brand Name & Mina
 * Font Consistency").
 *
 * Always renders the exact protected string `OOFROBOT` and applies the
 * Mina-first `font-brand` stack, so the wordmark looks identical on
 * Bengali and English pages and in both themes. `font-brand` is defined
 * once in app/globals.css (@theme) and Mina itself is loaded once via
 * next/font in app/[locale]/layout.tsx — no per-page font loading.
 *
 * Variants:
 * - "plain"    — the brand name in the surrounding size/weight/color.
 * - "wordmark" — the navbar/footer treatment, now Mina-first. The brand
 *                is the single word `OOFROBOT`, so it renders as one span;
 *                the legacy two-tone split (first word semibold + rest
 *                light/muted) only activates if the brand string ever
 *                contains a space again.
 */
export function BrandName({
  className,
  variant = "plain",
}: {
  className?: string;
  variant?: "plain" | "wordmark";
}) {
  const fontClass = className ? `font-brand ${className}` : "font-brand";

  if (variant === "wordmark") {
    // Split at the first space so the exact brand string is preserved even
    // if the constant is ever adjusted (single source of truth in lib/brand.ts).
    const spaceIndex = BRAND_NAME.indexOf(" ");
    if (spaceIndex === -1) {
      return <span className={fontClass}>{BRAND_NAME}</span>;
    }
    return (
      <span className={fontClass}>
        <span className="font-semibold">{BRAND_NAME.slice(0, spaceIndex)}</span>
        <span className="font-light text-neutral-400 dark:text-neutral-500">
          {" "}
          {BRAND_NAME.slice(spaceIndex + 1)}
        </span>
      </span>
    );
  }

  return <span className={fontClass}>{BRAND_NAME}</span>;
}

/**
 * Renders `text` with every `OOFROBOT` occurrence wrapped in <BrandName>,
 * so inline brand mentions inside translated strings (dictionaries, portal
 * copy) also get the Mina wordmark treatment.
 *
 * Strings without the brand name pass through unchanged, so it is always
 * safe to wrap any user-facing string with this helper — future pages get
 * the rule for free.
 */
export function withBrand(text: string): ReactNode {
  if (!text.includes(BRAND_NAME)) return text;

  const nodes: ReactNode[] = [];
  text.split(BRAND_NAME).forEach((part, index) => {
    if (index > 0) nodes.push(<BrandName key={`brand-${index}`} />);
    if (part) nodes.push(part);
  });
  return nodes;
}
