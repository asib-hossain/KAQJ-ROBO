"use client";

import { useEffect, useRef, useState } from "react";

import { useRouter } from "next/navigation";

import { AuthSubmit, FormAlert, authErrorKey } from "@/components/auth/auth-card";
import { authClient } from "@/lib/auth-client";
import type { Dictionary } from "@/i18n/dictionaries";

const CODE_LENGTH = 6;
const RESEND_COOLDOWN_SECONDS = 60;

type ErrorKey = keyof Dictionary["auth"]["errors"];

/**
 * 6-digit email verification code form. Part of the SAME Better Auth
 * verification system as the emailed link: it calls the provider's official
 * email-otp `verify-email` endpoint, so a correct code reaches the exact
 * same verified state (emailVerified=true, welcome email, auto sign-in).
 *
 * Inputs: one box per digit, digits only, auto-advance on type, backspace
 * moves back, full paste distributes across the boxes, mobile numeric
 * keypad via inputMode. Resend posts to the core send-verification-email
 * endpoint (which re-sends the email with BOTH link and a fresh code and
 * invalidates the previous code) with a client-side cooldown mirroring the
 * server's 3-per-60s rate limit.
 */
export function VerifyEmailForm({
  locale,
  t,
  initialEmail,
}: {
  locale: "bn" | "en";
  t: Dictionary["auth"];
  initialEmail: string;
}) {
  const router = useRouter();
  const [email, setEmail] = useState(initialEmail);
  const [digits, setDigits] = useState<string[]>(() => Array<string>(CODE_LENGTH).fill(""));
  const [busy, setBusy] = useState(false);
  const [errorKey, setErrorKey] = useState<ErrorKey | null>(null);
  const [resentNotice, setResentNotice] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const inputsRef = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((seconds) => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  /** Distributes one or many typed/pasted digits starting at `index`. */
  function enterDigits(index: number, raw: string) {
    const parsed = raw.replace(/\D/g, "");
    setDigits((current) => {
      const next = [...current];
      let cursor = index;
      for (const digit of parsed) {
        if (cursor >= CODE_LENGTH) break;
        next[cursor] = digit;
        cursor += 1;
      }
      if (parsed.length === 0) next[index] = "";
      return next;
    });
    const focusAt = Math.min(index + Math.max(parsed.length, 0), CODE_LENGTH - 1);
    if (parsed.length > 0) inputsRef.current[focusAt]?.focus();
  }

  function onKeyDown(index: number, event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Backspace" && !digits[index] && index > 0) {
      event.preventDefault();
      setDigits((current) => {
        const next = [...current];
        next[index - 1] = "";
        return next;
      });
      inputsRef.current[index - 1]?.focus();
      return;
    }
    if (event.key === "ArrowLeft" && index > 0) inputsRef.current[index - 1]?.focus();
    if (event.key === "ArrowRight" && index < CODE_LENGTH - 1) inputsRef.current[index + 1]?.focus();
  }

  function onPaste(index: number, event: React.ClipboardEvent<HTMLInputElement>) {
    event.preventDefault();
    enterDigits(index, event.clipboardData.getData("text"));
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const otp = digits.join("");
    if (!email.trim() || otp.length !== CODE_LENGTH) {
      setErrorKey("code_invalid");
      return;
    }
    setBusy(true);
    setErrorKey(null);
    setResentNotice(null);
    try {
      const { error } = await authClient.emailOtp.verifyEmail({
        email: email.trim(),
        otp,
      });
      if (error) {
        setErrorKey(authErrorKey(error.code, error.status));
        setBusy(false);
        return;
      }
      /* Same verified state as the link flow; the provider has already set
       * the session cookie (autoSignInAfterVerification). */
      setDone(true);
      setBusy(false);
      router.refresh();
      setTimeout(() => router.push(`/${locale}/dashboard`), 1500);
    } catch {
      setErrorKey("generic");
      setBusy(false);
    }
  }

  async function onResend() {
    setErrorKey(null);
    setResentNotice(null);
    if (!email.trim() || cooldown > 0) return;
    try {
      const { error } = await authClient.sendVerificationEmail({ email: email.trim() });
      if (error) {
        setErrorKey(authErrorKey(error.code, error.status));
        return;
      }
      /* The previous code is now dead server-side; start a clean entry. */
      setDigits(Array<string>(CODE_LENGTH).fill(""));
      setResentNotice(t.verifyCode.resendSent);
      setCooldown(RESEND_COOLDOWN_SECONDS);
      inputsRef.current[0]?.focus();
    } catch {
      setErrorKey("generic");
    }
  }

  if (done) {
    return (
      <div className="space-y-4">
        <FormAlert tone="info">
          <span className="block font-medium text-neutral-800 dark:text-neutral-100">{t.verifyCode.success}</span>
          <span className="mt-1 block">{t.verifyCode.successBody}</span>
        </FormAlert>
        <button
          type="button"
          onClick={() => router.push(`/${locale}/dashboard`)}
          className="inline-flex w-full items-center justify-center rounded-full bg-neutral-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-neutral-800 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
        >
          {t.verifyCode.goToDashboard}
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <label className="block">
        <span className="mb-2 block text-xs text-neutral-500">{t.verifyCode.email}</span>
        <input
          type="email"
          name="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className="w-full rounded-xl border border-neutral-200 bg-transparent px-4 py-3 text-sm outline-none transition focus:border-neutral-500 dark:border-neutral-700"
        />
      </label>

      <div>
        <span className="mb-2 block text-xs text-neutral-500">{t.verifyCode.code}</span>
        <div className="flex justify-between gap-2" role="group" aria-label={t.verifyCode.code}>
          {digits.map((digit, index) => (
            <input
              key={index}
              ref={(element) => {
                inputsRef.current[index] = element;
              }}
              value={digit}
              onChange={(event) => enterDigits(index, event.target.value)}
              onKeyDown={(event) => onKeyDown(index, event)}
              onPaste={(event) => onPaste(index, event)}
              onFocus={(event) => event.currentTarget.select()}
              inputMode="numeric"
              autoComplete={index === 0 ? "one-time-code" : "off"}
              aria-label={`${t.verifyCode.code} (${index + 1}/${CODE_LENGTH})`}
              className="h-14 w-full max-w-[3.25rem] rounded-xl border border-neutral-200 bg-transparent text-center text-xl font-semibold tracking-tight outline-none transition focus:border-neutral-500 dark:border-neutral-700"
            />
          ))}
        </div>
        <span className="mt-1.5 block text-xs text-neutral-400">{t.verifyCode.codeHint}</span>
      </div>

      {errorKey ? <FormAlert tone="error">{t.errors[errorKey]}</FormAlert> : null}
      {resentNotice && !errorKey ? <FormAlert tone="info">{resentNotice}</FormAlert> : null}

      <AuthSubmit label={t.verifyCode.submit} busy={busy} />

      <p className="text-sm text-neutral-500 dark:text-neutral-400">
        <button
          type="button"
          onClick={onResend}
          disabled={cooldown > 0 || !email.trim()}
          className="font-medium underline-offset-4 hover:underline disabled:cursor-not-allowed disabled:opacity-60 disabled:no-underline"
        >
          {cooldown > 0
            ? t.verifyCode.resendIn.replace("{seconds}", String(cooldown))
            : t.verifyCode.resend}
        </button>
      </p>
    </form>
  );
}
