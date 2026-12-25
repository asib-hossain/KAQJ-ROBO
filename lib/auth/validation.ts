/**
 * M1 — server-side registration/profile validation.
 *
 * Every rule here is enforced server-side (Better Auth `hooks.before`) — the
 * client-side mirror in components/auth is a UX nicety only and is never
 * trusted. Errors use stable machine codes so the bilingual UI can translate
 * them; messages never reveal whether an email/phone is already registered
 * (account-enumeration protection): uniqueness conflicts all surface as the
 * single generic `registration_failed` code.
 */

import { normalizeEmail, normalizePhone } from "./normalize";

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;
export const NAME_MAX_LENGTH = 80;

export type FieldErrors = Record<string, string>;

export interface RegistrationInput {
  name?: unknown;
  email?: unknown;
  phone?: unknown;
  password?: unknown;
  confirmPassword?: unknown;
}

export type RegistrationResult =
  | { ok: true; name: string; email: string; phone: string; password: string }
  | { ok: false; errors: FieldErrors; code: string };

const asString = (value: unknown): string =>
  typeof value === "string" ? value : "";

/** Shared e-mail shape check (registration + Owner Bootstrap config). */
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function validatePasswordShape(password: string, errors: FieldErrors): void {
  if (password.length < PASSWORD_MIN_LENGTH) {
    errors.password = "password_too_short";
  } else if (password.length > PASSWORD_MAX_LENGTH) {
    errors.password = "password_too_long";
  } else if (!/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
    /* Policy: letters and numbers required; keeps scrypt inputs strong. */
    errors.password = "password_weak";
  }
}

/**
 * Validates and normalizes the public-registration payload. Returns
 * `registration_failed` for uniqueness conflicts so the response cannot be
 * used to probe which emails or phones exist.
 */
export function validateRegistration(input: RegistrationInput): RegistrationResult {
  const errors: FieldErrors = {};

  const name = asString(input.name).trim();
  const email = normalizeEmail(asString(input.email));
  const rawPhone = asString(input.phone).trim();
  const password = asString(input.password);
  const confirmPassword = asString(input.confirmPassword);

  if (!name) errors.name = "name_required";
  else if (name.length > NAME_MAX_LENGTH) errors.name = "name_too_long";

  if (!email) errors.email = "email_required";
  else if (!EMAIL_PATTERN.test(email)) errors.email = "email_invalid";

  const phone = normalizePhone(rawPhone);
  if (!rawPhone) errors.phone = "phone_required";
  else if (!phone) errors.phone = "phone_invalid";

  if (!password) errors.password = "password_required";
  else validatePasswordShape(password, errors);

  if (!confirmPassword) errors.confirmPassword = "confirm_password_required";
  else if (password && confirmPassword !== password) {
    errors.confirmPassword = "password_mismatch";
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors, code: "validation_failed" };
  }

  return {
    ok: true,
    name,
    email,
    phone: phone as string,
    password,
  };
}

/** Validates a required, canonical phone collected at profile completion. */
export function validateProfilePhone(rawPhone: string): {
  ok: boolean;
  phone?: string;
  code?: string;
} {
  const phone = normalizePhone(rawPhone);
  if (!phone) {
    return { ok: false, code: "phone_invalid" };
  }
  return { ok: true, phone };
}
