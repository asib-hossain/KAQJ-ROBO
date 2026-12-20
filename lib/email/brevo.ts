/**
 * M1 — server-side transactional email service (decision D2: Brevo).
 *
 * Security properties:
 * - The API key lives only in the server-side environment variable
 *   `BREVO_API_KEY`. It is never logged, never returned to callers and never
 *   sent to the client. This module must only be imported from server code.
 * - Delivery failures are returned as `{ ok: false }` — the service never
 *   reports success when Brevo reports failure (Owner requirement, Section 8),
 *   and callers decide how to surface that (fail-safe, never silent success).
 * - Logs carry no API keys and no recipient PII (only template keys and
 *   Brevo response status codes).
 *
 * Brevo API: POST https://api.brevo.com/v3/smtp/email with the `api-key`
 * header. Docs: developers.brevo.com/reference/sendtransactionalemail.
 */

const BREVO_ENDPOINT = "https://api.brevo.com/v3/smtp/email";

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

function isConfigured(): boolean {
  return Boolean(process.env.BREVO_API_KEY && process.env.BREVO_SENDER_EMAIL);
}

export function emailServiceConfigured(): boolean {
  return isConfigured();
}

function sender(): { email: string; name?: string } {
  const email = process.env.BREVO_SENDER_EMAIL as string;
  const name = process.env.BREVO_SENDER_NAME;
  return name ? { email, name } : { email };
}

/**
 * Sends one transactional email through Brevo. Never throws: all failures
 * (including missing configuration) come back as `{ ok: false, error }` with
 * a safe, non-sensitive reason string.
 */
export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  if (!isConfigured()) {
    return {
      ok: false,
      error: "email_provider_not_configured",
    };
  }

  let response: Response;
  try {
    response = await fetch(BREVO_ENDPOINT, {
      method: "POST",
      headers: {
        "api-key": process.env.BREVO_API_KEY as string,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        sender: sender(),
        to: [
          {
            email: input.to.email,
            ...(input.to.name ? { name: input.to.name } : {}),
          },
        ],
        subject: input.subject,
        htmlContent: input.html,
        textContent: input.text,
      }),
    });
  } catch {
    /* Network/DNS failure — reason string stays generic. */
    return { ok: false, error: "email_delivery_network_error" };
  }

  if (!response.ok) {
    /* Log only the status code — never the key and never the payload. */
    console.error(
      `[email] brevo delivery failed with status ${response.status}`,
    );
    return { ok: false, error: `email_delivery_failed_${response.status}` };
  }

  let messageId = "";
  try {
    const body = (await response.json()) as { messageId?: string };
    messageId = typeof body.messageId === "string" ? body.messageId : "";
  } catch {
    /* 2xx without a JSON body is still a success. */
  }
  return { ok: true, messageId };
}
