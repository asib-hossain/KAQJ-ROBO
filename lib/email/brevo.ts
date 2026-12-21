/**
 * M1 — server-side transactional email service (decision D2: Brevo SMTP
 * relay).
 *
 * Transport: the Brevo SMTP relay over STARTTLS — `SMTP_HOST`
 * (smtp-relay.brevo.com) on `SMTP_PORT` (587, the Owner-provided relay),
 * authenticated with the relay login (`SMTP_USER`) and relay key
 * (`SMTP_PASSWORD`). The verified sender identity stays in
 * `BREVO_SENDER_EMAIL` / `BREVO_SENDER_NAME` (names kept from the original
 * design so callers and documentation are unaffected). Port 587 uses an
 * implicit requirement of TLS upgrade (`requireTLS: true`): the client
 * refuses to hand over credentials or message content without STARTTLS.
 *
 * Security properties:
 * - All credentials live only in server-side environment variables. They are
 *   never logged, never returned to callers, never sent to the client and
 *   never appear in an error reason string. This module must only be
 *   imported from server code.
 * - Delivery failures are returned as `{ ok: false }` — the service never
 *   reports success when the relay reports failure (Owner requirement,
 *   AUTH-M1 Section 8), and callers decide how to surface that (fail-safe,
 *   never silent success).
 * - Logs carry no credentials, no tokens and no recipient PII (only the
 *   failure classification code below).
 *
 * Nodemailer 10 error codes are classified into stable, safe reason strings:
 * EAUTH/ENOAUTH → auth failure; ECONNECTION/ESOCKET/ETIMEDOUT/EDNS/EPROXY →
 * network failure; ETLS/EREQUIRETLS → TLS failure; everything else →
 * generic delivery failure.
 */

import { createTransport } from "nodemailer";

export interface EmailRecipient {
  email: string;
  name?: string;
}

export interface SendEmailInput {
  to: EmailRecipient;
  subject: string;
  html: string;
  text: string;
}

export type SendEmailResult =
  | { ok: true; messageId: string }
  | { ok: false; error: string };

interface SmtpConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  fromEmail: string;
  fromName?: string;
}

const DEFAULT_SMTP_PORT = 587;

/** Nodemailer codes that mean "the relay rejected the credentials". */
const AUTH_CODES = new Set(["EAUTH", "ENOAUTH"]);
/** Nodemailer codes that mean "the connection never made it". */
const NETWORK_CODES = new Set([
  "ECONNECTION",
  "ESOCKET",
  "ETIMEDOUT",
  "EDNS",
  "EPROXY",
]);
/** Nodemailer codes that mean "the TLS/STARTTLS upgrade failed". */
const TLS_CODES = new Set(["ETLS", "EREQUIRETLS"]);

/**
 * Reads and validates the SMTP configuration from the environment.
 * Returns null when anything required is missing or malformed so callers
 * get one uniform "not configured" failure instead of a half-open relay.
 */
function readConfig(): SmtpConfig | null {
  const host = process.env.SMTP_HOST?.trim();
  const user = process.env.SMTP_USER?.trim();
  const password = process.env.SMTP_PASSWORD;
  const fromEmail = process.env.BREVO_SENDER_EMAIL?.trim();
  if (!host || !user || !password || !fromEmail) return null;

  const portRaw = process.env.SMTP_PORT?.trim() ?? "";
  const port = portRaw === "" ? DEFAULT_SMTP_PORT : Number.parseInt(portRaw, 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;

  const fromName = process.env.BREVO_SENDER_NAME?.trim() || undefined;
  return { host, port, user, password, fromEmail, fromName };
}

export function emailServiceConfigured(): boolean {
  return readConfig() !== null;
}

/** Maps any nodemailer failure to a safe reason string (no credentials). */
function classify(error: unknown): string {
  const code = (error as { code?: string } | null)?.code ?? "";
  if (AUTH_CODES.has(code)) return "email_delivery_auth_failed";
  if (TLS_CODES.has(code)) return "email_delivery_tls_failed";
  if (NETWORK_CODES.has(code)) return "email_delivery_network_error";
  return "email_delivery_failed";
}

/**
 * Sends one transactional email through the Brevo SMTP relay. Never throws:
 * all failures (including missing configuration) come back as
 * `{ ok: false, error }` with a safe, non-sensitive reason string. A fresh
 * non-pooled connection is used per message — correct for serverless, where
 * held-open sockets are undesirable.
 */
export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const config = readConfig();
  if (!config) {
    return { ok: false, error: "email_provider_not_configured" };
  }

  try {
    const transporter = createTransport({
      host: config.host,
      port: config.port,
      /* 587 → plaintext socket upgraded via STARTTLS before AUTH/MAIL.
       * 465 → implicit TLS from the first byte. */
      secure: config.port === 465,
      /* Refuse to send credentials or content without TLS. */
      requireTLS: true,
      auth: { user: config.user, pass: config.password },
      /* Bounded so a stuck relay can never hang a serverless function. */
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });

    const info = await transporter.sendMail({
      from: config.fromName
        ? { name: config.fromName, address: config.fromEmail }
        : config.fromEmail,
      to: input.to.name
        ? { name: input.to.name, address: input.to.email }
        : input.to.email,
      subject: input.subject,
      html: input.html,
      text: input.text,
    });

    return {
      ok: true,
      messageId: typeof info?.messageId === "string" ? info.messageId : "",
    };
  } catch (error) {
    /* Log only the classification code — never the key, the recipient or the
     * underlying error message (which may echo server details). */
    const reason = classify(error);
    console.error(`[email] smtp delivery failed (${reason})`);
    return { ok: false, error: reason };
  }
}
