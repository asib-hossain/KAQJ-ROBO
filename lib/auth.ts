import { eq } from "drizzle-orm";
import { createHmac } from "node:crypto";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { admin, emailOTP } from "better-auth/plugins";
import { adminAc, userAc } from "better-auth/plugins/admin/access";

import { getDatabase } from "@/db";
import {
  isLastActiveOwnerActionBlocked,
  readUserPolicyRow,
} from "@/db/queries/admin-management";
import { accounts, rateLimits, sessions, users, verifications } from "@/db/schema";
import { normalizePhone } from "@/lib/auth/normalize";
import { buildTrustedOrigins, resolveBaseURL } from "@/lib/auth/origins";
import { validateRegistration } from "@/lib/auth/validation";
import { sendEmail } from "@/lib/email/brevo";
import { renderTemplate } from "@/lib/email/templates";

/**
 * M1 — Better Auth server instance (server-only module).
 *
 * Never import this file from a client component: it opens the database and
 * reads every auth secret. Client code uses lib/auth-client.ts instead.
 *
 * Design references: the approved A1 plan (Sections 5–11) and the Owner's
 * 2026-12-20 M1 authorization decisions D1–D8. Key verified behaviors of
 * better-auth@1.7.31 relied on here:
 * - `emailAndPassword.requireEmailVerification: true` → sign-up sends a
 *   verification email, unverified accounts cannot sign in, and duplicate
 *   email sign-ups return the uniform (enumeration-safe) response.
 * - `socialProviders.google.requireEmailVerification: true` → a Google email
 *   is only accepted when Google reports it verified (D4); account linking
 *   additionally requires the trusted provider + verified email, so no
 *   duplicate accounts are created when emails match (Section 4).
 * - admin plugin with `defaultRole: "customer"` satisfies the existing
 *   `customer|owner` CHECK constraint on every provider-created row, and
 *   `adminRoles: ["owner"]` + explicit `roles` keeps every admin endpoint
 *   owner-only server-side (D5). Role is never read from client input.
 */

const SEVEN_DAYS_SECONDS = 60 * 60 * 24 * 7;
const ONE_DAY_SECONDS = 60 * 60 * 24;

/**
 * Admin Phase 2 — Better Auth admin endpoints that can remove an Owner from
 * the platform. The before-hook below guards them so the LAST ACTIVE Owner
 * can never be demoted, banned or removed, no matter which owner-only
 * surface is used (the Admin Management API additionally refuses owner rows
 * by construction).
 */
const OWNER_GUARD_PATHS = new Set(["/admin/set-role", "/admin/ban-user", "/admin/remove-user"]);

/**
 * Email verification policy. The 6-digit code expires together with the
 * verification link (Better Auth's default link expiry is 3600 seconds, as
 * verified in better-auth@1.7.31 `createEmailVerificationToken`), so both
 * paths share one consistent window.
 */
const VERIFICATION_EXPIRES_IN_SECONDS = 60 * 60;
/** Failed code entries allowed before the code is locked (brute-force bound). */
const CODE_ALLOWED_ATTEMPTS = 3;
/** Identifier prefix Better Auth's email-otp plugin uses in `verifications`. */
const EMAIL_OTP_IDENTIFIER_PREFIX = "email-verification-otp-";

/**
 * Peppered hash for code storage. The email-otp plugin is configured with
 * this function (`storeOTP`), so `verifications.value` never holds the
 * plaintext code — only `HMAC-SHA256(server secret, context + code)`. An
 * attacker who reads the database alone cannot brute-force a 6-digit code
 * offline because the pepper lives only in the server environment. Codes
 * already stored become invalid if the secret is rotated; users simply
 * request a fresh email (no other state depends on the old value).
 */
async function hashEmailOtp(otp: string): Promise<string> {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) {
    throw new Error("BETTER_AUTH_SECRET must be set to store verification codes");
  }
  return createHmac("sha256", secret)
    .update(`kaqj-robo:email-verification-otp:${otp}`)
    .digest("base64url");
}

/* Deployment origin policy (baseURL + trustedOrigins) lives in the pure,
 * unit-testable module lib/auth/origins.ts. The production origin used to
 * be hardcoded here as https://kaqj-robo.vercel.app; that domain was retired
 * with the OOFROBOT rename (2026-12-26) and is deliberately no longer
 * trusted — not even when a stale BETTER_AUTH_URL/VERCEL_URL still carries
 * it: resolveBaseURL skips retired origins before they can become the
 * baseURL (Better Auth would otherwise trust that origin implicitly), and
 * buildTrustedOrigins filters them again as defense in depth. The new
 * https://oofrobot.vercel.app origin is always trusted explicitly
 * (see buildTrustedOrigins). */

/**
 * True when a Better Auth verification token belongs to the email-change
 * flow. Better Auth 1.7.31 routes change-email verification through the
 * same `sendVerificationEmail` callback (no requestType argument), but its
 * token payload carries an `updateTo` claim only for that flow, so the
 * callback can select the dedicated template. The token is decoded
 * read-only, never logged, and Better Auth re-verifies the signature when
 * the link is actually used — a parse failure just falls back to the
 * registration template.
 */
function isEmailChangeToken(token: string): boolean {
  try {
    const payload = JSON.parse(
      Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"),
    ) as { updateTo?: unknown };
    return typeof payload.updateTo === "string" && payload.updateTo.length > 0;
  } catch {
    return false;
  }
}

const baseURL = resolveBaseURL();

/**
 * D7 — Google OAuth is enabled only where the environment explicitly opts in
 * (the intended production configuration). Preview deployments therefore run
 * email/password authentication only, even if Google credentials exist.
 */
const googleEnabled =
  process.env.ENABLE_GOOGLE_OAUTH === "true" &&
  Boolean(process.env.GOOGLE_CLIENT_ID) &&
  Boolean(process.env.GOOGLE_CLIENT_SECRET);

function buildAuth() {
  return betterAuth({
  baseURL,
  trustedOrigins: buildTrustedOrigins(baseURL),

  database: drizzleAdapter(getDatabase(), {
    provider: "sqlite",
    schema: {
      user: users,
      session: sessions,
      account: accounts,
      verification: verifications,
      rateLimit: rateLimits,
    },
  }),

  advanced: {
    /* Project convention: application-generated UUID primary keys. */
    generateId: () => crypto.randomUUID(),
    cookiePrefix: "kaqj-robo",
  },

  emailAndPassword: {
    enabled: true,
    /* D4 — email/password registration requires email verification. */
    requireEmailVerification: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
    /* T08 — password reset terminates every existing session immediately. */
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      const template = renderTemplate("password_reset", {
        name: user.name,
        url,
      });
      const result = await sendEmail({
        to: { email: user.email, name: user.name },
        subject: template.subject,
        html: template.html,
        text: template.text,
      });
      if (!result.ok) {
        /* Never log keys or recipient addresses; retry via /forget-password. */
        console.error(`[email] password reset delivery failed: ${result.error}`);
      }
    },
  },

  emailVerification: {
    /*
     * sendOnSignUp: true dispatches the verification email for email/password
     * registrations. Verified Google sign-ins never trigger it (their
     * emailVerified is already true), satisfying D4 rule 7; unverified
     * Google registrations are blocked from signing in by the provider's
     * requireEmailVerification option.
     */
    sendOnSignUp: true,
    /*
     * OTP-only policy (Owner, 2026-12-21): a user who registered but never
     * entered the code must be able to come back later and log in with the
     * correct email + password WITHOUT getting dashboard access — and that
     * attempt must deliver a fresh code. better-auth@1.7.31 implements
     * exactly this via `sendOnSignIn` (verified in dist/api/routes/
     * sign-in.mjs and typed in @better-auth/core): the core sign-in route
     * validates the password FIRST, then — only for an unverified account —
     * calls this same sendVerificationEmail callback (fresh code issued,
     * OTP-only email sent) and rejects the sign-in with FORBIDDEN
     * EMAIL_NOT_VERIFIED before any session is created. Repeated attempts
     * are bounded by the sign-in endpoint's database-backed 3-per-10s rate
     * limit, and every code issue invalidates the previous one.
     */
    sendOnSignIn: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url, token }) => {
      /* Registration verification and email-change verification share this
       * callback; the token payload decides which template renders.
       *
       * OTP-only policy: the REGISTRATION email deliberately never renders
       * `url` — better-auth@1.7.31 signs the link token as an in-memory JWT
       * (createEmailVerificationToken persists nothing), so once the URL is
       * not rendered the link path is fully disabled: no token is ever
       * delivered, stored or logged, and the 6-digit code on
       * /{locale}/verify-email is the only verification path. The code is
       * bound to this user's email by the plugin's identifier
       * (`email-verification-otp-<email>`), so it can never verify a
       * different account; the plaintext exists only inside this email —
       * storage keeps the HMAC-peppered hash, logs nothing. The email-change
       * flow keeps its delivered link (unrelated flow, unchanged). */
      const isEmailChange = isEmailChangeToken(token);
      let code: string | undefined;
      if (!isEmailChange) {
        code = await getAuth().api.createVerificationOTP({
          body: { email: user.email, type: "email-verification" },
        });
      }
      const template = renderTemplate(
        isEmailChange ? "email_change_verification" : "registration_verification",
        isEmailChange ? { name: user.name, url } : { name: user.name, code },
      );
      const result = await sendEmail({
        to: { email: user.email, name: user.name },
        subject: template.subject,
        html: template.html,
        text: template.text,
      });
      if (!result.ok) {
        console.error(`[email] verification delivery failed: ${result.error}`);
      }
    },
    afterEmailVerification: async (user) => {
      /* A successful verification through EITHER path (link or code) makes
       * the pending 6-digit code unusable: the plugin's atomic consume
       * already removed it on the code path, and this delete covers the
       * link path so a stale code can never verify afterwards. */
      await getDatabase()
        .delete(verifications)
        .where(eq(verifications.identifier, `${EMAIL_OTP_IDENTIFIER_PREFIX}${user.email.toLowerCase()}`));

      const template = renderTemplate("welcome", { name: user.name });
      const result = await sendEmail({
        to: { email: user.email, name: user.name },
        subject: template.subject,
        html: template.html,
        text: template.text,
      });
      if (!result.ok) {
        console.error(`[email] welcome delivery failed: ${result.error}`);
      }
    },
  },

  user: {
    additionalFields: {
      phone: {
        type: "string",
        required: false,
        input: true,
        returned: true,
      },
      /* confirmPassword is intentionally NOT a declared additional field:
       * the adapter's schema check requires every declared field to exist as
       * a column, and it must never be stored. It is validated in the
       * before-hook straight from the request body and then deleted. */
    },
    changeEmail: {
      /* Email change requires verification of the new address. */
      enabled: true,
    },
  },

  /* D8 — seven-day lifetime, refreshed at most once per day. */
  session: {
    expiresIn: SEVEN_DAYS_SECONDS,
    updateAge: ONE_DAY_SECONDS,
  },

  /* Section 4 — secure account linking: same verified email only, Google as
   * the sole trusted provider, never across different emails. */
  account: {
    accountLinking: {
      enabled: true,
      trustedProviders: ["google"],
      allowDifferentEmails: false,
    },
  },

  socialProviders: googleEnabled
    ? {
        google: {
          clientId: process.env.GOOGLE_CLIENT_ID as string,
          clientSecret: process.env.GOOGLE_CLIENT_SECRET as string,
          /* D4 — accept Google sign-ins only for verified emails. */
          requireEmailVerification: true,
        },
      }
    : {},

  plugins: [
    admin({
      /* D5 — the owner role, expressed in the provider's permission model
       * AND independently re-enforced server-side by lib/api-owner-guard.ts. */
      adminRoles: ["owner"],
      /* Every provider-created user is a customer — matches the database
       * CHECK constraint (users_role_check) and prevents public
       * privilege escalation (T13). */
      defaultRole: "customer",
      roles: {
        owner: adminAc,
        customer: userAc,
        /* Admin Phase 2: the `admin` role holds NO Better Auth admin
         * statements (userAc) and is NOT in adminRoles, so Better Auth's own
         * admin endpoints stay owner-only. Admin panel capabilities are
         * resolved exclusively by our server layer (lib/auth/authorize.ts +
         * admin_permissions), never by this plugin. */
        admin: userAc,
      },
    }),
    /* 6-digit email verification code — the ONLY verification path for
     * email/password accounts (OTP-only policy: the emailed link is
     * temporarily disabled). The plugin stores codes in the EXISTING
     * `verifications` table — no new table, no migration. Security posture
     * (verified against better-auth@1.7.31 source):
     * - codes come from crypto.getRandomValues with rejection sampling
     *   (defaultOTPGenerator → generateRandomString(6, "0-9"));
     * - storage keeps only the peppered HMAC hash (storeOTP below) — never
     *   plaintext, never logged, never in a URL (POST body only);
     * - verification is atomic (consume-then-compare) with constant-time
     *   comparison; 3 failed entries lock the code (TOO_MANY_ATTEMPTS);
     * - expiry is 3600s (60 minutes); resending deletes the previous code
     *   row before issuing the new one;
     * - endpoint rate limits: 3 requests / 60s on verify and on OTP sends
     *   (database storage, shared with the other auth endpoints);
     * - `overrideDefaultEmailVerification` and `sendVerificationOnSignUp`
     *   stay OFF: the registration email is rendered by our existing
     *   sendVerificationEmail callback (code only), while the verification
     *   page's RESEND uses this plugin's own send endpoint below. */
    emailOTP({
      otpLength: 6,
      expiresIn: VERIFICATION_EXPIRES_IN_SECONDS,
      allowedAttempts: CODE_ALLOWED_ATTEMPTS,
      storeOTP: { hash: hashEmailOtp },
      /* Required plugin option — now load-bearing: the verification page's
       * resend button calls /email-otp/send-verification-otp, which issues a
       * fresh code (invalidating the previous one) and renders it through
       * this callback. The plugin boundary only passes the email, so the
       * display name is resolved read-only from the users table for the
       * personal greeting. */
      sendVerificationOTP: async ({ email, otp, type }) => {
        if (type !== "email-verification") return; /* other types not used in this app */
        const [row] = await getDatabase()
          .select({ name: users.name })
          .from(users)
          .where(eq(users.email, email.toLowerCase()))
          .limit(1);
        const template = renderTemplate("verification_code", {
          name: row?.name ?? "",
          code: otp,
        });
        const result = await sendEmail({
          to: { email },
          subject: template.subject,
          html: template.html,
          text: template.text,
        });
        if (!result.ok) {
          console.error(`[email] code delivery failed: ${result.error}`);
        }
      },
    }),
    nextCookies(),
  ],

  rateLimit: {
    /* Database-backed so limits hold across Vercel serverless instances. */
    enabled: true,
    storage: "database",
    /* Defaults (verified in better-auth 1.7.31): 3 attempts / 10s on
     * sign-in, sign-up and credential changes; 3 / 60s on password-reset
     * and verification-email requests. */
  },

  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      /* Admin Phase 2 — last-active-Owner protection + verified-promotion
       * rule on Better Auth admin endpoints. This guard is purely additive:
       * it never touches the sign-in/OTP/session paths and only ever denies,
       * so existing authentication behavior is unchanged.
       *
       * - set-role: blocking a demotion (or ban/removal below) of the LAST
       *   active Owner enforces "the last active Owner cannot be removed or
       *   demoted"; granting `owner` stays an explicit Owner provisioning
       *   power (parity with scripts/provision-owner.mjs).
       * - set-role → `admin`: the target must have a verified email — the
       *   same promotion precondition the Admin Management API enforces.
       */
      if (OWNER_GUARD_PATHS.has(ctx.path)) {
        const body = ctx.body as Record<string, unknown> | undefined;
        const targetId = typeof body?.userId === "string" ? body.userId : "";
        if (targetId) {
          const denial = (code: string) =>
            new APIError("FORBIDDEN", {
              message: code,
              code,
            });

          if (ctx.path === "/admin/set-role") {
            const newRole = typeof body?.role === "string" ? body.role : null;
            if (
              newRole &&
              newRole !== "owner" &&
              (await isLastActiveOwnerActionBlocked(getDatabase(), targetId))
            ) {
              throw denial("last_active_owner_protected");
            }
            if (newRole === "admin") {
              const target = await readUserPolicyRow(getDatabase(), targetId);
              if (target && !target.emailVerified) {
                throw denial("target_email_not_verified");
              }
            }
          } else if (await isLastActiveOwnerActionBlocked(getDatabase(), targetId)) {
            throw denial("last_active_owner_protected");
          }
        }
      }

      /* Server-side registration validation (Owner Section 3 rule 1):
       * all required fields, formats and normalization enforced here. */
      if (ctx.path === "/sign-up/email") {
        const body = ctx.body as Record<string, unknown>;

        const result = validateRegistration(body);
        if (!result.ok) {
          throw new APIError("BAD_REQUEST", {
            message: result.code,
            code: result.code,
            details: result.errors,
          });
        }

        /* Uniqueness pre-check for the normalized phone (Section 3 rules
         * 2–4). The message is deliberately generic and identical for both
         * uniqueness conflicts so responses cannot be used to probe which
         * phones exist; the unique index backstops concurrent races. */
        const existingPhone = await getDatabase()
          .select({ id: users.id })
          .from(users)
          .where(eq(users.phone, result.phone))
          .limit(1);
        if (existingPhone.length > 0) {
          throw new APIError("UNPROCESSABLE_ENTITY", {
            message: "registration_failed",
            code: "registration_failed",
          });
        }

        body.name = result.name;
        body.email = result.email;
        body.phone = result.phone;
        /* confirmPassword is validated above and then removed so it never
         * reaches user creation or storage. */
        delete body.confirmPassword;
        return { context: { body } };
      }

      /* Normalize direct phone updates (profile completion via API). */
      if (ctx.path === "/update-user") {
        const data = (ctx.body as { data?: Record<string, unknown> }).data;
        if (data && typeof data.phone === "string" && data.phone !== "") {
          const phone = normalizePhone(data.phone);
          if (!phone) {
            throw new APIError("BAD_REQUEST", {
              message: "phone_invalid",
              code: "phone_invalid",
            });
          }
          data.phone = phone;
        }
      }
      return;
      }),
    },
  });
}

export type Auth = ReturnType<typeof buildAuth>;

/**
 * Singleton accessor — like db/index.ts, building the instance (and opening
 * the database) is deferred until first use so that importing this module
 * never touches the environment and `next build` never needs a database.
 */
let authInstance: Auth | null = null;

export function getAuth(): Auth {
  authInstance ??= buildAuth();
  return authInstance;
}

export type AuthSession = Awaited<ReturnType<Auth["api"]["getSession"]>>;
