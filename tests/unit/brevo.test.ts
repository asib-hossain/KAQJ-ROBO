import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

/**
 * Unit tests for the Brevo SMTP relay transport (D2).
 *
 * The nodemailer module is replaced with an in-process mock: no SMTP
 * connection is ever attempted, no credentials leave this process and no
 * real email is sent anywhere in this suite.
 */

const { createTransportMock, sendMailMock } = vi.hoisted(() => {
  const sendMailMock = vi.fn();
  const createTransportMock = vi.fn(() => ({ sendMail: sendMailMock }));
  return { createTransportMock, sendMailMock };
});

vi.mock("nodemailer", () => ({
  createTransport: createTransportMock,
}));

import { emailServiceConfigured, sendEmail } from "@/lib/email/brevo";

const ENV_KEYS = [
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_USER",
  "SMTP_PASSWORD",
  "BREVO_SENDER_EMAIL",
  "BREVO_SENDER_NAME",
] as const;

const savedEnv: Record<string, string | undefined> = {};

const fullConfig = (): Record<string, string> => ({
  SMTP_HOST: "smtp-relay.brevo.com",
  SMTP_PORT: "587",
  SMTP_USER: "test-login@smtp-brevo.example",
  SMTP_PASSWORD: "test-only-fake-password",
  BREVO_SENDER_EMAIL: "noreply@example.com",
  BREVO_SENDER_NAME: "KAQJ ROBO",
});

const input = {
  to: { email: "recipient@example.com", name: "Recipient" },
  subject: "KAQJ ROBO · Verify your email",
  html: "<p>Verify</p>",
  text: "Verify",
};

beforeEach(() => {
  for (const key of ENV_KEYS) {
    savedEnv[key] = process.env[key];
    delete process.env[key];
  }
  vi.resetAllMocks();
  createTransportMock.mockImplementation(() => ({ sendMail: sendMailMock }));
  sendMailMock.mockResolvedValue({ messageId: "msg-1" });
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

describe("brevo email service — SMTP configuration validation (D2)", () => {
  it.each([
    ["SMTP_HOST"],
    ["SMTP_USER"],
    ["SMTP_PASSWORD"],
    ["BREVO_SENDER_EMAIL"],
  ])("reports not-configured when %s is missing, without opening a connection", async (key) => {
    const config = fullConfig();
    delete config[key];
    for (const [envKey, value] of Object.entries(config)) {
      process.env[envKey] = value;
    }

    expect(emailServiceConfigured()).toBe(false);

    const result = await sendEmail(input);
    expect(result).toEqual({ ok: false, error: "email_provider_not_configured" });
    expect(createTransportMock).not.toHaveBeenCalled();
    expect(sendMailMock).not.toHaveBeenCalled();
  });

  it.each(["not-a-port", "0", "70000", "-1"])(
    "reports not-configured for malformed SMTP_PORT=%s",
    async (port) => {
      process.env.SMTP_HOST = "smtp-relay.brevo.com";
      process.env.SMTP_PORT = port;
      process.env.SMTP_USER = "test-login@smtp-brevo.example";
      process.env.SMTP_PASSWORD = "test-only-fake-password";
      process.env.BREVO_SENDER_EMAIL = "noreply@example.com";

      expect(emailServiceConfigured()).toBe(false);
      const result = await sendEmail(input);
      expect(result).toEqual({ ok: false, error: "email_provider_not_configured" });
      expect(createTransportMock).not.toHaveBeenCalled();
    },
  );

  it("defaults SMTP_PORT to 587 (STARTTLS) when unset", async () => {
    const config = fullConfig();
    delete config.SMTP_PORT;
    for (const [key, value] of Object.entries(config)) {
      process.env[key] = value;
    }
    expect(emailServiceConfigured()).toBe(true);

    await sendEmail(input);

    expect(createTransportMock).toHaveBeenCalledWith(
      expect.objectContaining({ port: 587, secure: false, requireTLS: true }),
    );
  });

  it("requires STARTTLS on port 587 and uses implicit TLS on 465", async () => {
    for (const [key, value] of Object.entries(fullConfig())) {
      process.env[key] = value;
    }
    await sendEmail(input);
    expect(createTransportMock).toHaveBeenCalledWith(
      expect.objectContaining({
        host: "smtp-relay.brevo.com",
        port: 587,
        secure: false,
        requireTLS: true,
        auth: { user: "test-login@smtp-brevo.example", pass: "test-only-fake-password" },
      }),
    );

    createTransportMock.mockClear();
    process.env.SMTP_PORT = "465";
    await sendEmail(input);
    expect(createTransportMock).toHaveBeenCalledWith(
      expect.objectContaining({ port: 465, secure: true, requireTLS: true }),
    );
  });
});

describe("brevo email service — transport behavior (D2)", () => {
  beforeEach(() => {
    for (const [key, value] of Object.entries(fullConfig())) {
      process.env[key] = value;
    }
  });

  it("sends through the relay with sender, recipient and rendered content", async () => {
    const result = await sendEmail(input);

    expect(result).toEqual({ ok: true, messageId: "msg-1" });
    expect(sendMailMock).toHaveBeenCalledTimes(1);
    const mail = sendMailMock.mock.calls[0][0] as Record<string, unknown>;
    expect(mail.from).toEqual({ name: "KAQJ ROBO", address: "noreply@example.com" });
    expect(mail.to).toEqual({ name: "Recipient", address: "recipient@example.com" });
    expect(mail.subject).toBe(input.subject);
    expect(mail.html).toBe(input.html);
    expect(mail.text).toBe(input.text);
    /* Credentials travel only in the transport auth config, never in mail. */
    expect(JSON.stringify(mail)).not.toContain("test-only-fake-password");
  });

  it("falls back to a bare from-address when BREVO_SENDER_NAME is unset", async () => {
    delete process.env.BREVO_SENDER_NAME;
    await sendEmail(input);
    const mail = sendMailMock.mock.calls[0][0] as Record<string, unknown>;
    expect(mail.from).toBe("noreply@example.com");
  });

  it("returns an empty messageId when the relay answer omits one", async () => {
    sendMailMock.mockResolvedValue(undefined);
    const result = await sendEmail(input);
    expect(result).toEqual({ ok: true, messageId: "" });
  });

  it.each([
    ["EAUTH", "email_delivery_auth_failed"],
    ["ENOAUTH", "email_delivery_auth_failed"],
    ["ETLS", "email_delivery_tls_failed"],
    ["EREQUIRETLS", "email_delivery_tls_failed"],
    ["ECONNECTION", "email_delivery_network_error"],
    ["ESOCKET", "email_delivery_network_error"],
    ["ETIMEDOUT", "email_delivery_network_error"],
    ["EDNS", "email_delivery_network_error"],
    ["EENVELOPE", "email_delivery_failed"],
    [undefined, "email_delivery_failed"],
  ])(
    "never reports success when nodemailer fails with code %s",
    async (code, expected) => {
      sendMailMock.mockRejectedValue(
        code ? Object.assign(new Error("transport failure"), { code }) : new Error("transport failure"),
      );
      const result = await sendEmail(input);
      expect(result).toEqual({ ok: false, error: expected });
    },
  );

  it("keeps credentials, recipients and tokens out of logs on failure", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    sendMailMock.mockRejectedValue(
      Object.assign(
        new Error(
          "relayed message contains test-only-fake-password for test-login@smtp-brevo.example",
        ),
        { code: "EENVELOPE" },
      ),
    );

    const result = await sendEmail(input);

    expect(result).toEqual({ ok: false, error: "email_delivery_failed" });
    for (const call of errorSpy.mock.calls) {
      const logged = call.map((part) => String(part)).join(" ");
      expect(logged).not.toContain("test-only-fake-password");
      expect(logged).not.toContain("test-login@smtp-brevo.example");
      expect(logged).not.toContain("recipient@example.com");
      expect(logged).not.toContain(input.subject);
    }
    errorSpy.mockRestore();
  });
});
