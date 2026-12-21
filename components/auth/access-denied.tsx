import Link from "next/link";

import type { Dictionary } from "@/i18n/dictionaries";
import { BrandName } from "@/components/brand-name";

/**
 * M1 — in-layout 403 for authenticated non-owners on admin surfaces
 * (plan Section 7.2: the 403 response is rendered inside the site layout;
 * hiding the admin UI is never relied upon as security — every admin API
 * enforces authorization independently).
 */
export function AccessDenied({
  locale,
  dict,
  reason,
}: {
  locale: string;
  dict: Dictionary;
  reason: "forbidden" | "account_suspended";
}) {
  return (
    <main className="min-h-[calc(100vh-4rem)] bg-neutral-50 px-4 py-10 text-neutral-950 dark:bg-neutral-950 dark:text-white sm:px-6">
      <div className="mx-auto w-full max-w-md rounded-3xl border border-neutral-200 bg-white p-6 dark:border-neutral-800 dark:bg-neutral-900/60 sm:p-8">
        <p className="mb-2 text-[11px] font-semibold tracking-[.24em] text-neutral-500">
          <BrandName /> · 403
        </p>
        <h1 className="font-display text-2xl font-semibold tracking-tight">
          {dict.auth.errors[reason]}
        </h1>
        <p className="mt-3 text-sm leading-6 text-neutral-500 dark:text-neutral-400">
          {dict.auth.errors[reason]}
        </p>
        <p className="mt-6 text-sm">
          <Link
            href={`/${locale}/dashboard`}
            className="font-medium underline-offset-4 hover:underline"
          >
            {dict.auth.actions.dashboard} →
          </Link>
        </p>
      </div>
    </main>
  );
}
