"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";

import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { RobotModel } from "@/lib/site";
import { CONTACT_EMAIL } from "@/lib/site";

/**
 * W2 pre-order interaction — a clearly disclosed, contact-based flow.
 *
 * There is no backend yet: nothing is stored and no real order is placed.
 * Submitting the form opens the visitor's email app with a prefilled
 * message to the approved contact address. The disclosure below the form
 * states this explicitly, in both languages.
 */
export function PreorderDialog({
  robot,
  locale,
  dict,
}: {
  robot: RobotModel;
  locale: Locale;
  dict: Dictionary;
}) {
  const copy = dict.home.preorder;
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    nameRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const close = () => {
    setOpen(false);
    if (sent) {
      setSent(false);
      setName("");
      setEmail("");
      setMessage("");
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    if (!trimmedName || !trimmedEmail.includes("@")) return;

    const subject = encodeURIComponent(`Pre-order interest: ${robot.name}`);
    const body = encodeURIComponent(
      [
        `${copy.formName}: ${trimmedName}`,
        `${copy.formEmail}: ${trimmedEmail}`,
        `${copy.formMessage}: ${message.trim() || "—"}`,
        "",
        `— kaqjrobo website (${locale})`,
      ].join("\n"),
    );
    window.location.href = `mailto:${CONTACT_EMAIL}?subject=${subject}&body=${body}`;
    setSent(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-full bg-neutral-900 px-7 py-3 text-sm font-medium text-white transition-colors hover:bg-neutral-700 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-300"
      >
        {dict.home.showcase.preorder}
      </button>

      {open ? (
        <div className="fixed inset-0 z-[80] flex items-end justify-center p-4 sm:items-center">
          <button
            type="button"
            aria-label={copy.close}
            tabIndex={-1}
            onClick={close}
            className="absolute inset-0 cursor-default bg-neutral-950/70 backdrop-blur-sm"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="preorder-title"
            className="relative w-full max-w-md rounded-3xl border border-neutral-200 bg-white p-8 shadow-2xl dark:border-neutral-800 dark:bg-neutral-900"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3
                  id="preorder-title"
                  className="font-display text-xl font-light tracking-tight"
                >
                  {copy.title}
                </h3>
                <p className="mt-1 text-xs tracking-wide text-neutral-400 dark:text-neutral-500">
                  {robot.name}
                </p>
              </div>
              <button
                type="button"
                aria-label={copy.close}
                onClick={close}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-neutral-400 transition-colors hover:text-neutral-900 dark:hover:text-neutral-100"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  className="size-4"
                >
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
              </button>
            </div>

            {sent ? (
              <div className="mt-6">
                <p className="text-sm font-light leading-relaxed text-neutral-500 dark:text-neutral-400">
                  {copy.opened}
                </p>
                <a
                  href={`mailto:${CONTACT_EMAIL}`}
                  className="mt-4 inline-block text-sm font-medium underline underline-offset-4"
                >
                  {CONTACT_EMAIL}
                </a>
                <button
                  type="button"
                  onClick={close}
                  className="mt-8 w-full rounded-full border border-neutral-300 px-6 py-2.5 text-sm font-medium text-neutral-700 transition-colors hover:border-neutral-900 dark:border-neutral-700 dark:text-neutral-300 dark:hover:border-neutral-100"
                >
                  {copy.close}
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                <label className="block">
                  <span className="text-xs text-neutral-500 dark:text-neutral-400">
                    {copy.formName}
                  </span>
                  <input
                    ref={nameRef}
                    required
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-neutral-200 bg-transparent px-4 py-2.5 text-sm outline-none transition-colors focus:border-neutral-900 dark:border-neutral-700 dark:focus:border-neutral-100"
                  />
                </label>
                <label className="block">
                  <span className="text-xs text-neutral-500 dark:text-neutral-400">
                    {copy.formEmail}
                  </span>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-neutral-200 bg-transparent px-4 py-2.5 text-sm outline-none transition-colors focus:border-neutral-900 dark:border-neutral-700 dark:focus:border-neutral-100"
                  />
                </label>
                <label className="block">
                  <span className="text-xs text-neutral-500 dark:text-neutral-400">
                    {copy.formMessage}
                  </span>
                  <textarea
                    rows={3}
                    value={message}
                    onChange={(event) => setMessage(event.target.value)}
                    className="mt-1.5 w-full resize-none rounded-xl border border-neutral-200 bg-transparent px-4 py-2.5 text-sm outline-none transition-colors focus:border-neutral-900 dark:border-neutral-700 dark:focus:border-neutral-100"
                  />
                </label>
                <p className="text-xs leading-relaxed text-neutral-400 dark:text-neutral-500">
                  {copy.disclosure}
                </p>
                <button
                  type="submit"
                  className="w-full rounded-full bg-neutral-900 px-6 py-3 text-sm font-medium text-white transition-colors hover:bg-neutral-700 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-300"
                >
                  {copy.submit}
                </button>
              </form>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}
