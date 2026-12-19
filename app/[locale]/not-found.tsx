import Link from "next/link";

/**
 * Locale-agnostic 404. Unknown sub-paths under a locale land here.
 * Bilingual by design; W2 can localize it properly.
 */
export default function NotFound() {
  return (
    <section className="flex min-h-[calc(100vh-8rem)] flex-col items-center justify-center px-6 text-center">
      <p className="font-display text-sm tracking-[0.3em] text-neutral-400 dark:text-neutral-500">
        404
      </p>
      <h1 className="mt-4 font-display text-3xl font-light tracking-tight sm:text-4xl">
        পৃষ্ঠা পাওয়া যায়নি
        <span className="text-neutral-300 dark:text-neutral-600"> · </span>
        Page not found
      </h1>
      <Link
        href="/"
        className="mt-8 text-sm text-neutral-500 underline-offset-4 transition-colors hover:text-neutral-900 hover:underline dark:text-neutral-400 dark:hover:text-neutral-100"
      >
        হোমে ফিরে যান / Back to home
      </Link>
    </section>
  );
}
