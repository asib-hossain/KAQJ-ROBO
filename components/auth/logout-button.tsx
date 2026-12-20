"use client";

import { useState } from "react";

import { useRouter } from "next/navigation";

import { authClient } from "@/lib/auth-client";

/**
 * M1 — logout control (plan flow F4). Sign-out deletes the server-side
 * session row and clears the cookie, then the browser returns to the
 * locale home. Rendered additively on the gated dashboard/admin pages —
 * the existing portal components stay untouched.
 */
export function LogoutButton({
  locale,
  label,
}: {
  locale: "bn" | "en";
  label: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function onLogout() {
    setBusy(true);
    try {
      await authClient.signOut();
    } finally {
      router.replace(`/${locale}`);
      router.refresh();
    }
  }

  return (
    <button
      type="button"
      onClick={onLogout}
      disabled={busy}
      className="rounded-full border border-neutral-200 px-4 py-2.5 text-sm transition hover:bg-neutral-100 disabled:opacity-60 dark:border-neutral-800 dark:hover:bg-neutral-900"
    >
      {busy ? "…" : label}
    </button>
  );
}
