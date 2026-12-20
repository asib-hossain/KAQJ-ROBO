/**
 * M1 — transactional email templates (bilingual: Bengali first, English
 * second; per project convention `bn` is the primary locale).
 *
 * No per-user locale preference is stored in the schema, so every email
 * carries both languages. Templates render deterministic text and never
 * include secrets, passwords or API keys (Owner requirement, Section 8).
 *
 * Order templates (`orderConfirmationEmail`, `orderStatusNotificationEmail`)
 * are typed stubs reserved for a later milestone; they are intentionally not
 * wired anywhere in M1.
 */

export interface TemplateVariables {
  name: string;
  url?: string;
}

export type EmailTemplate =
  | "registration_verification"
  | "welcome"
  | "password_reset"
  | "email_change_verification"
  | "order_confirmation"
  | "order_status_notification";

const APP = "KAQJ ROBO";

const esc = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const greeting = (name: string): string =>
  name ? esc(name) : "KAQJ ROBO";

function layout(title: string, bnBody: string, enBody: string, ctaLabel?: string, ctaUrl?: string): {
  subject: string;
  html: string;
  text: string;
} {
  const cta =
    ctaLabel && ctaUrl
      ? `<p style="margin:24px 0"><a href="${esc(ctaUrl)}" style="display:inline-block;padding:12px 24px;border-radius:999px;background:#171717;color:#ffffff;text-decoration:none;font-size:14px">${esc(ctaLabel)}</a></p><p style="font-size:12px;color:#737373;word-break:break-all">BN link: ${esc(ctaUrl)}</p>`
      : "";

  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;padding:24px">
<h1 style="font-size:20px;margin:0 0 16px">${esc(APP)}</h1>
<h2 style="font-size:16px;margin:0 0 12px">${esc(title)}</h2>
<div style="font-size:14px;line-height:1.7;color:#171717">
<p>${bnBody}</p>
<hr style="border:none;border-top:1px solid #e5e5e5;margin:16px 0" />
<p style="color:#525252">${enBody}</p>
${cta}
</div>
<p style="font-size:11px;color:#a3a3a3;margin-top:24px">${esc(APP)} — automated message · স্বয়ংক্রিয় বার্তা</p>
</div>`;

  const text = [`${APP} — ${title}`, "", bnBody.replace(/<[^>]+>/g, ""), "", enBody.replace(/<[^>]+>/g, ""), ctaUrl ? `Link: ${ctaUrl}` : ""]
    .filter(Boolean)
    .join("\n");

  return { subject: `${APP} · ${title}`, html, text };
}

/** Registration email verification (also reused for email-change links). */
export function verificationEmail(variables: TemplateVariables): {
  subject: string;
  html: string;
  text: string;
} {
  const url = variables.url as string;
  return layout(
    "Verify your email · ইমেইল যাচাই করুন",
    `নমস্কার ${greeting(variables.name)}, নিচের লিঙ্কে ক্লিক করে আপনার ইমেইল যাচাই করুন। লিঙ্কটি একবার ব্যবহারযোগ্য এবং সীমিত সময়ের জন্য বৈধ।`,
    `Hello ${greeting(variables.name)}, please confirm your email address using the link below. The link is single-use and expires.`,
    "Verify email · ইমেইল যাচাই করুন",
    url,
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
    `নমস্কার ${greeting(variables.name)}, আপনার অ্যাকাউন্ট যাচাই সম্পন্ন হয়েছে। KAQJ ROBO-তে আপনাকে স্বাগতম — এখন আপনি আপনার ড্যাশবোর্ড ব্যবহার করতে পারবেন।`,
    `Hello ${greeting(variables.name)}, your account is verified. Welcome to KAQJ ROBO — you can now use your dashboard.`,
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
    `নমস্কার ${greeting(variables.name)}, পাসওয়ার্ড রিসেট করতে নিচের লিঙ্কে ক্লিক করুন। আপনি যদি অনুরোধ না করে থাকেন, তাহলে এই ইমেইল উপেক্ষা করুন — আপনার পাসওয়ার্ড অপরিবর্তিত থাকবে।`,
    `Hello ${greeting(variables.name)}, use the link below to reset your password. If you did not request this, ignore this email — your password stays unchanged.`,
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
    `নমস্কার ${greeting(variables.name)}, আপনার অ্যাকাউন্টের ইমেইল পরিবর্তন নিশ্চিত করতে নিচের লিঙ্কটি ব্যবহার করুন। লিঙ্কটি একবার ব্যবহারযোগ্য।`,
    `Hello ${greeting(variables.name)}, use the link below to confirm your new email address. The link is single-use.`,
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
    `${greeting(variables.name)}, অর্ডার নিশ্চিতকরণ ইমেইল একটি পরবর্তী মাইলস্টোনে সক্রিয় হবে।`,
    `Hello ${greeting(variables.name)}, order confirmation emails activate in a later milestone.`,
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
    `${greeting(variables.name)}, অর্ডার স্ট্যাটাস নোটিফিকেশন একটি পরবর্তী মাইলস্টোনে সক্রিয় হবে।`,
    `Hello ${greeting(variables.name)}, order status notifications activate in a later milestone.`,
  );
}

const TEMPLATE_BUILDERS: Record<
  EmailTemplate,
  (variables: TemplateVariables) => { subject: string; html: string; text: string }
> = {
  registration_verification: verificationEmail,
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
