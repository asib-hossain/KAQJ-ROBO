import type { ReactNode } from "react";

/**
 * W1 placeholder layout for route stubs.
 * Each stub is replaced by a real page in W2/W3.
 */
export function PagePlaceholder({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <section className="flex min-h-[calc(100vh-8rem)] flex-col items-center justify-center px-6 text-center">
      <h1 className="font-display text-4xl font-light tracking-tight sm:text-5xl">
        {title}
      </h1>
      {children ? (
        <div className="mt-6 max-w-xl text-sm font-light leading-relaxed text-neutral-500 dark:text-neutral-400 sm:text-base">
          {children}
        </div>
      ) : null}
    </section>
  );
}
