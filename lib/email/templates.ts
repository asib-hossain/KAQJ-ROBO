/**
 * M1 — transactional email templates (bilingual: Bengali first, English
 * second; per project convention `bn` is the primary locale).
 *
 * No per-user locale preference is stored in the schema, so every email
 * carries both languages. Templates render deterministic text and never
 * include secrets, passwords or API keys (Owner requirement, Section 8).
 *
 * Greetings are deliberately formal and neutral: "প্রিয় <name>," in the
 * Bengali section and "Hello <name>," in the English section. When no name
 * is available they fall back to "প্রিয় ব্যবহারকারী," / "Hello,".
 *
 * Order templates (`orderConfirmationEmail`, `orderStatusNotificationEmail`)
 * are typed stubs reserved for a later milestone; they are intentionally not
 * wired anywhere in M1.
 */

export interface TemplateVariables {
  name: string;
  url?: string;
  /** 6-digit numeric verification code rendered inside the email. */
  code?: string;
}

export type EmailTemplate =
  | "registration_verification"
  | "verification_code"
  | "welcome"
  | "password_reset"
  | "email_change_verification"
  | "order_confirmation"
  | "order_status_notification";

const APP = "KAQJ ROBO";

/**
 * Brand rule (Owner requirement): the protected `KAQJ ROBO` name always
 * renders with the Mina font stack — same rule as the website wordmark.
 * Email clients that refuse web fonts fall back to Arial; the brand string
 * itself is never altered, so plain-text parts and subjects stay exact.
 */
const BRAND_FONT_STYLE = "font-family:'Mina',Arial,Helvetica,sans-serif";

const brandHtml = (value: string): string =>
  value.split(APP).join(`<span style="${BRAND_FONT_STYLE}">${APP}</span>`);

const esc = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/** Bengali section greeting — formal "প্রিয় <name>," with a neutral fallback. */
const bnGreeting = (name: string | undefined): string =>
  name && name.trim() ? `প্রিয় ${esc(name.trim())},` : "প্রিয় ব্যবহারকারী,";

/** English section greeting — "Hello <name>," with a neutral fallback. */
const enGreeting = (name: string | undefined): string =>
  name && name.trim() ? `Hello ${esc(name.trim())},` : "Hello,";

/**
 * The verification code block is rendered only for exactly six digits: the
 * template can never display arbitrary or malformed strings in the prominent
 * code box, and tests can locate the code through the stable data attribute.
 */
const isSixDigitCode = (code: string | undefined): code is string =>
  typeof code === "string" && /^\d{6}$/.test(code);

function codeBlockHtml(code: string): string {
  return `<div style="margin:20px 0;padding:16px;background:#f5f5f5;border:1px solid #e5e5e5;border-radius:12px;text-align:center">
<p style="margin:0 0 8px;font-size:11px;letter-spacing:.14em;color:#737373;text-transform:uppercase">Verification code · যাচাই কোড</p>
<p style="margin:0;font-size:30px;font-weight:700;letter-spacing:.3em;font-family:'Courier New',Courier,monospace;color:#171717" data-verification-code="${esc(code)}">${esc(code)}</p>
</div>`;
}

function layout(
  title: string,
  bnBody: string,
  enBody: string,
  ctaLabel?: string,
  ctaUrl?: string,
  code?: string,
): {
  subject: string;
  html: string;
  text: string;
} {
  const cta =
    ctaLabel && ctaUrl
      ? `<p style="margin:24px 0"><a href="${esc(ctaUrl)}" style="display:inline-block;padding:12px 24px;border-radius:999px;background:#171717;color:#ffffff;text-decoration:none;font-size:14px">${esc(ctaLabel)}</a></p><p style="font-size:12px;color:#737373;word-break:break-all">BN link: ${esc(ctaUrl)}</p>`
      : "";

  const showCode = isSixDigitCode(code);
  const codeHtml = showCode ? codeBlockHtml(code) : "";
  const codeText = showCode ? `Verification code · যাচাই কোড: ${code}` : "";

  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;padding:24px">
<h1 style="font-size:20px;margin:0 0 16px">${brandHtml(esc(APP))}</h1>
<h2 style="font-size:16px;margin:0 0 12px">${esc(title)}</h2>
<div style="font-size:14px;line-height:1.7;color:#171717">
<p>${brandHtml(bnBody)}</p>
<hr style="border:none;border-top:1px solid #e5e5e5;margin:16px 0" />
<p style="color:#525252">${brandHtml(enBody)}</p>
${codeHtml}
${cta}
</div>
<p style="font-size:11px;color:#a3a3a3;margin-top:24px">${brandHtml(esc(APP))} — automated message · স্বয়ংক্রিয় বার্তা</p>
</div>`;

  const text = [
    `${APP} — ${title}`,
    "",
    bnBody.replace(/<[^>]+>/g, ""),
    "",
    enBody.replace(/<[^>]+>/g, ""),
    codeText,
    ctaUrl ? `Link: ${ctaUrl}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  return { subject: `${APP} · ${title}`, html, text };
}

/**
 * Registration email verification — 6-digit OTP ONLY (Owner policy, 2026-12-21:
 * email-link verification is temporarily disabled). The verification URL and
 * button are deliberately not rendered: the single verification path is the
 * code entered on /{locale}/verify-email. Password-reset and email-change
 * emails keep their delivered links (unrelated flows, unchanged).
 */
export function verificationEmail(variables: TemplateVariables): {
  subject: string;
  html: string;
  text: string;
} {
  return layout(
    "Verify your email · ইমেইল যাচাই করুন",
    `${bnGreeting(variables.name)} আপনার ${APP} অ্যাকাউন্টের ইমেইল ঠিকানা নিশ্চিত করতে নিচের ৬ ডিজিটের কোডটি যাচাই পৃষ্ঠায় ব্যবহার করুন। কোডটি একবারই ব্যবহারযোগ্য এবং নির্দিষ্ট সময় পর মেয়াদোত্তীর্ণ হবে।`,
    `${enGreeting(variables.name)} Please verify your email address to activate your ${APP} account. Enter the 6-digit code below on the verification page. The code is single-use and expires after a limited time.`,
    undefined,
    undefined,
    variables.code,
  );
}

/**
 * Code-only verification email — sent by the email-otp plugin's own
 * resend endpoint (`/email-otp/send-verification-otp`), which the
 * verification page uses for resends. No user name is known at the plugin
 * boundary, so the callback resolves it read-only from the users table;
 * when it cannot, the neutral greeting fallback applies.
 */
export function emailCodeEmail(variables: TemplateVariables): {
  subject: string;
  html: string;
  text: string;
} {
  return layout(
    "Your verification code · আপনার যাচাই কোড",
    `${bnGreeting(variables.name)} আপনার ${APP} ইমেইল যাচাইয়ের জন্য নিচের ৬ ডিজিটের কোডটি ব্যবহার করুন। কোডটি একবারই ব্যবহারযোগ্য এবং নির্দিষ্ট সময় পর মেয়াদোত্তীর্ণ হবে।`,
    `${enGreeting(variables.name)} Use the 6-digit code below to verify your ${APP} email address. The code is single-use and expires after a limited time.`,
    undefined,
    undefined,
    variables.code,
  );
}

/** Sent after a new account becomes verified. */
export function welcomeEmail(variables: TemplateVariables): {
  subject: string;
  html: string;
  text: string;
} {
  return layout(
    "Welcome · স্বাগতম",
    `${bnGreeting(variables.name)} আপনার অ্যাকাউন্ট যাচাই সম্পন্ন হয়েছে। ${APP}-তে আপনাকে স্বাগতম — এখন আপনি আপনার ড্যাশবোর্ড ব্যবহার করতে পারবেন।`,
    `${enGreeting(variables.name)} your account is verified. Welcome to ${APP} — you can now use your dashboard.`,
  );
}

/** Password reset (expiring, single-use token link). */
export function passwordResetEmail(variables: TemplateVariables): {
  subject: string;
  html: string;
  text: string;
} {
  const url = variables.url as string;
  return layout(
    "Password reset · পাসওয়ার্ড রিসেট",
    `${bnGreeting(variables.name)} পাসওয়ার্ড রিসেট করতে নিচের লিঙ্কে ক্লিক করুন। আপনি যদি অনুরোধ না করে থাকেন, তাহলে এই ইমেইল উপেক্ষা করুন — আপনার পাসওয়ার্ড অপরিবর্তিত থাকবে।`,
    `${enGreeting(variables.name)} use the link below to reset your password. If you did not request this, ignore this email — your password stays unchanged.`,
    "Reset password · পাসওয়ার্ড রিসেট",
    url,
  );
}

/**
 * Email-change confirmation. Better Auth reuses the verification-token
 * pipeline with `requestType: "change-email-verification"`, so this renders
 * the same single-use link pattern.
 */
export function emailChangeEmail(variables: TemplateVariables): {
  subject: string;
  html: string;
  text: string;
} {
  const url = variables.url as string;
  return layout(
    "Confirm your new email · নতুন ইমেইল নিশ্চিত করুন",
    `${bnGreeting(variables.name)} আপনার অ্যাকাউন্টের ইমেইল পরিবর্তন নিশ্চিত করতে নিচের লিঙ্কটি ব্যবহার করুন। লিঙ্কটি একবার ব্যবহারযোগ্য।`,
    `${enGreeting(variables.name)} use the link below to confirm your new email address. The link is single-use.`,
    "Confirm email · ইমেইল নিশ্চিত করুন",
    url,
  );
}

/**
 * Future integration (not wired in M1): order confirmation.
 * Variables intentionally match the final shape so wiring later needs no
 * template change.
 */
export function orderConfirmationEmail(variables: TemplateVariables): {
  subject: string;
  html: string;
  text: string;
} {
  return layout(
    "Order confirmation · অর্ডার নিশ্চিতকরণ",
    `${bnGreeting(variables.name)} অর্ডার নিশ্চিতকরণ ইমেইল একটি পরবর্তী মাইলস্টোনে সক্রিয় হবে।`,
    `${enGreeting(variables.name)} order confirmation emails activate in a later milestone.`,
  );
}

/**
 * Future integration (not wired in M1): order status notification.
 */
export function orderStatusNotificationEmail(variables: TemplateVariables): {
  subject: string;
  html: string;
  text: string;
} {
  return layout(
    "Order status update · অর্ডার স্ট্যাটাস",
    `${bnGreeting(variables.name)} অর্ডার স্ট্যাটাস নোটিফিকেশন ইমেইল একটি পরবর্তী মাইলস্টোনে সক্রিয় হবে।`,
    `${enGreeting(variables.name)} order status notifications activate in a later milestone.`,
  );
}

const TEMPLATE_BUILDERS: Record<
  EmailTemplate,
  (variables: TemplateVariables) => { subject: string; html: string; text: string }
> = {
  registration_verification: verificationEmail,
  verification_code: emailCodeEmail,
  welcome: welcomeEmail,
  password_reset: passwordResetEmail,
  email_change_verification: emailChangeEmail,
  order_confirmation: orderConfirmationEmail,
  order_status_notification: orderStatusNotificationEmail,
};

export function renderTemplate(
  template: EmailTemplate,
  variables: TemplateVariables,
): { subject: string; html: string; text: string } {
  return TEMPLATE_BUILDERS[template](variables);
}
