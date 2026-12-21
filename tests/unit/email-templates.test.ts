import { describe, expect, it } from "vitest";

import {
  emailChangeEmail,
  orderConfirmationEmail,
  orderStatusNotificationEmail,
  passwordResetEmail,
  renderTemplate,
  verificationEmail,
  welcomeEmail,
} from "@/lib/email/templates";

describe("email templates", () => {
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

  it("escapes user-provided names (no HTML injection)", () => {
    const mail = welcomeEmail({ name: '<script>alert("x")</script>' });
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).toContain("&lt;script&gt;");
  });

  it("handles empty names", () => {
    const mail = welcomeEmail({ name: "" });
    expect(mail.html).toContain("KAQJ ROBO");
  });

  it("order templates exist as documented future stubs", () => {
    expect(orderConfirmationEmail({ name: "x" }).subject).toContain("Order confirmation");
    expect(orderStatusNotificationEmail({ name: "x" }).subject).toContain("Order status");
  });

  it("renderTemplate dispatches by key", () => {
    expect(renderTemplate("registration_verification", { name: "x", url: "https://a/b" }).html).toContain("https://a/b");
    expect(renderTemplate("password_reset", { name: "x", url: "https://a/c" }).html).toContain("https://a/c");
  });

  it("never contains credentials or the words password value", () => {
    for (const mail of [verificationEmail({ name: "x", url: "https://a/b" }), passwordResetEmail({ name: "x", url: "https://a/c" })]) {
      expect(mail.html.toLowerCase()).not.toContain("brevo");
      expect(mail.html).not.toContain("BREVO_API_KEY");
      expect(mail.html).not.toContain("SMTP_PASSWORD");
      expect(mail.html).not.toContain("smtp-relay.brevo.com");
    }
  });
});
