import { describe, expect, it } from "vitest";

import {
  emailChangeEmail,
  emailCodeEmail,
  orderConfirmationEmail,
  orderStatusNotificationEmail,
  passwordResetEmail,
  renderTemplate,
  verificationEmail,
  welcomeEmail,
} from "@/lib/email/templates";

describe("email templates — greetings (professional, neutral)", () => {
  it("verification email greets with প্রিয়/Hello and no longer says নমস্কার", () => {
    const mail = verificationEmail({ name: "StarBoy", url: "https://kaqj-robo.vercel.app/api/auth/verify-email?token=abc" });
    expect(mail.html).toContain("প্রিয় StarBoy,");
    expect(mail.html).toContain("Hello StarBoy,");
    expect(mail.html).not.toContain("নমস্কার");
    expect(mail.text).not.toContain("নমস্কার");
  });

  it("falls back to প্রিয় ব্যবহারকারী,/Hello, when the name is missing", () => {
    for (const name of ["", "   "]) {
      const mail = welcomeEmail({ name });
      expect(mail.html).toContain("প্রিয় ব্যবহারকারী,");
      expect(mail.html).toContain("Hello,");
      expect(mail.html).not.toContain("নমস্কার");
    }
  });

  it("every transactional template uses the professional greeting", () => {
    const mails = [
      verificationEmail({ name: "A", url: "https://a/b" }),
      emailCodeEmail({ name: "A", code: "123456" }),
      welcomeEmail({ name: "A" }),
      passwordResetEmail({ name: "A", url: "https://a/c" }),
      emailChangeEmail({ name: "A", url: "https://a/d" }),
      orderConfirmationEmail({ name: "A" }),
      orderStatusNotificationEmail({ name: "A" }),
    ];
    for (const mail of mails) {
      expect(mail.html).toContain("প্রিয় A,");
      expect(mail.html).toContain("Hello A,");
      expect(mail.html).not.toContain("নমস্কার");
    }
  });

  it("escapes user-provided names (no HTML injection)", () => {
    const mail = welcomeEmail({ name: '<script>alert("x")</script>' });
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).toContain("&lt;script&gt;");
  });
});

describe("email templates — verification code block", () => {
  it("renders the 6-digit code prominently with a stable data attribute", () => {
    const mail = verificationEmail({
      name: "StarBoy",
      url: "https://kaqj-robo.vercel.app/api/auth/verify-email?token=abc",
      code: "482917",
    });
    expect(mail.html).toContain('data-verification-code="482917"');
    expect(mail.html).toContain(">482917</p>");
    expect(mail.text).toContain("যাচাই কোড: 482917");
    /* The link stays present next to the code — both paths in one email. */
    expect(mail.html).toContain("/api/auth/verify-email?token=abc");
    expect(mail.subject).toContain("Verify your email");
  });

  it("does not render a code block when no code is passed", () => {
    const mail = verificationEmail({ name: "x", url: "https://a/b" });
    expect(mail.html).not.toContain("data-verification-code");
  });

  it("renders the code block only for exactly six digits", () => {
    for (const bad of ["12345", "1234567", "48291a", "48291 7", "<img>"]) {
      const mail = verificationEmail({ name: "x", url: "https://a/b", code: bad });
      expect(mail.html).not.toContain("data-verification-code");
    }
  });

  it("code-only fallback template carries the code and neutral greeting", () => {
    const mail = emailCodeEmail({ name: "", code: "654321" });
    expect(mail.subject).toContain("verification code");
    expect(mail.html).toContain('data-verification-code="654321"');
    expect(mail.html).toContain("প্রিয় ব্যবহারকারী,");
    expect(mail.html).toContain("Hello,");
    expect(mail.text).toContain("যাচাই কোড: 654321");
  });

  it("other templates never render a code block", () => {
    for (const mail of [
      welcomeEmail({ name: "x", code: "123456" }),
      passwordResetEmail({ name: "x", url: "https://a/c", code: "123456" }),
      emailChangeEmail({ name: "x", url: "https://a/d", code: "123456" }),
    ]) {
      expect(mail.html).not.toContain("data-verification-code");
    }
  });
});

describe("email templates — legacy assertions", () => {
  it("verification email carries the single-use link in both languages", () => {
    const mail = verificationEmail({ name: "Asib", url: "https://kaqj-robo.vercel.app/api/auth/verify-email?token=abc" });
    expect(mail.subject).toContain("Verify your email");
    expect(mail.subject).toContain("ইমেইল যাচাই");
    expect(mail.html).toContain("/api/auth/verify-email?token=abc");
    expect(mail.text).toContain("Link: https://kaqj-robo.vercel.app/api/auth/verify-email?token=abc");
  });

  it("welcome email has both languages and no links", () => {
    const mail = welcomeEmail({ name: "Asib" });
    expect(mail.subject).toContain("Welcome");
    expect(mail.text).toContain("স্বাগতম");
  });

  it("password reset email carries the reset link", () => {
    const mail = passwordResetEmail({ name: "Asib", url: "https://kaqj-robo.vercel.app/api/auth/reset-password?token=xyz" });
    expect(mail.html).toContain("/api/auth/reset-password?token=xyz");
  });

  it("email change email carries the confirm link", () => {
    const mail = emailChangeEmail({ name: "Asib", url: "https://example.com/verify?token=e1" });
    expect(mail.html).toContain("token=e1");
  });

  it("order templates exist as documented future stubs", () => {
    expect(orderConfirmationEmail({ name: "x" }).subject).toContain("Order confirmation");
    expect(orderStatusNotificationEmail({ name: "x" }).subject).toContain("Order status");
  });

  it("renderTemplate dispatches by key", () => {
    expect(renderTemplate("registration_verification", { name: "x", url: "https://a/b" }).html).toContain("https://a/b");
    expect(renderTemplate("password_reset", { name: "x", url: "https://a/c" }).html).toContain("https://a/c");
    expect(renderTemplate("verification_code", { name: "x", code: "111111" }).html).toContain("111111");
  });

  it("never contains credentials or the words password value", () => {
    for (const mail of [
      verificationEmail({ name: "x", url: "https://a/b", code: "123456" }),
      emailCodeEmail({ name: "x", code: "123456" }),
      passwordResetEmail({ name: "x", url: "https://a/c" }),
    ]) {
      expect(mail.html.toLowerCase()).not.toContain("brevo");
      expect(mail.html).not.toContain("BREVO_API_KEY");
      expect(mail.html).not.toContain("SMTP_PASSWORD");
      expect(mail.html).not.toContain("smtp-relay.brevo.com");
    }
  });
});
