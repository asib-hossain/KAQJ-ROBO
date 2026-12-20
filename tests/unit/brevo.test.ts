import { afterEach, describe, expect, it, vi } from "vitest";

import { emailServiceConfigured, sendEmail } from "@/lib/email/brevo";

const originalKey = process.env.BREVO_API_KEY;
const originalSender = process.env.BREVO_SENDER_EMAIL;

afterEach(() => {
  if (originalKey === undefined) delete process.env.BREVO_API_KEY;
  else process.env.BREVO_API_KEY = originalKey;
  if (originalSender === undefined) delete process.env.BREVO_SENDER_EMAIL;
  else process.env.BREVO_SENDER_EMAIL = originalSender;
  vi.unstubAllGlobals();
});

describe("brevo email service (D2)", () => {
  it("reports not-configured without network calls when the key is missing", async () => {
    delete process.env.BREVO_API_KEY;
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const result = await sendEmail({ to: { email: "a@b.c" }, subject: "s", html: "<p/>", text: "t" });

    expect(result).toEqual({ ok: false, error: "email_provider_not_configured" });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(emailServiceConfigured()).toBe(false);
  });

  it("sends via Brevo REST API and reports success", async () => {
    process.env.BREVO_API_KEY = "test-key-for-mock-only";
    process.env.BREVO_SENDER_EMAIL = "noreply@example.com";
    const fetchSpy = vi.fn(async () =>
      new Response(JSON.stringify({ messageId: "msg-1" }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchSpy);

    const result = await sendEmail({ to: { email: "a@b.c", name: "A" }, subject: "s", html: "<p/>", text: "t" });

    expect(result).toEqual({ ok: true, messageId: "msg-1" });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.brevo.com/v3/smtp/email");
    expect(init.method).toBe("POST");
  });

  it("never reports success when Brevo reports failure", async () => {
    process.env.BREVO_API_KEY = "test-key-for-mock-only";
    process.env.BREVO_SENDER_EMAIL = "noreply@example.com";
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 500 }));

    const result = await sendEmail({ to: { email: "a@b.c" }, subject: "s", html: "<p/>", text: "t" });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("email_delivery_failed_500");
  });

  it("treats network errors as delivery failures without throwing", async () => {
    process.env.BREVO_API_KEY = "test-key-for-mock-only";
    process.env.BREVO_SENDER_EMAIL = "noreply@example.com";
    vi.stubGlobal("fetch", async () => {
      throw new Error("dns failure");
    });

    const result = await sendEmail({ to: { email: "a@b.c" }, subject: "s", html: "<p/>", text: "t" });

    expect(result).toEqual({ ok: false, error: "email_delivery_network_error" });
  });

  it("keeps the API key out of the request URL", async () => {
    process.env.BREVO_API_KEY = "test-key-for-mock-only";
    process.env.BREVO_SENDER_EMAIL = "noreply@example.com";
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({}), { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);

    await sendEmail({ to: { email: "a@b.c" }, subject: "s", html: "<p/>", text: "t" });

    const [url] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).not.toContain("test-key-for-mock-only");
  });
});
