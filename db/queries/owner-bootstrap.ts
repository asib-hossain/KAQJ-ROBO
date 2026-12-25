import { and, eq, isNotNull, lte, ne, or, sql, type SQL } from "drizzle-orm";

import { maskEmail } from "@/lib/owner-bootstrap";

import type { Database } from "../index";
import { ADMIN_AUDIT_ACTIONS } from "./admin-management";
import {
  adminAuditLogs,
  rateLimits,
  siteSettings,
  users,
  type User,
} from "../schema";

/**
 * ENV-based Owner Bootstrap — server-side provisioning battery
 * (docs/OWNER-BOOTSTRAP.md).
 *
 * This is the query layer for the one-time provisioning of the PRIMARY
 * `owner` account from the deployed server. It deliberately reuses the exact
 * safeguards of the existing out-of-band mechanism (scripts/provision-owner.mjs)
 * instead of introducing new ones:
 *
 * - the target must be an EXISTING account matching OWNER_EMAIL and
 *   OWNER_PHONE (both from server env — no identity from any request);
 * - the email must be verified (the OTP flow remains the gate — never bypassed);
 * - the current role must be `customer`;
 * - the promotion is a single-row scoped UPDATE whose WHERE clause re-encodes
 *   EVERY precondition (id + email + phone + verified + customer + not
 *   suspended) — the database engine is the final enforcement point;
 * - all preconditions are re-validated on a fresh read INSIDE the promotion
 *   transaction (BEGIN IMMEDIATE via @libsql/client's default "write" mode),
 *   so a concurrent profile update, suspension or role change can never slip
 *   between "validated" and "promoted" (TOCTOU-proof);
 * - the outcome is recorded in the immutable `admin_audit_logs` trail, and
 * - the operation is idempotent and DISABLES itself after success via a
 *   `site_settings` flag (plus the role guard): once completed, every later
 *   invocation is a no-op refusal, even with the correct secret.
 *
 * Additional fail-closed states beyond the script (defense in depth):
 * - actively suspended accounts are refused (same rule as Admin Management);
 * - a DIFFERENT owner account already existing refuses the run
 *   (`owner_already_exists`) — this path provisions the primary owner only;
 * - secret-authenticated refusals are audited (`owner_bootstrap_refused`).
 */

/** site_settings key of the write-once disable flag (requirement: disable after success). */
export const OWNER_BOOTSTRAP_SETTINGS_KEY = "owner_bootstrap_completed_at";

export const OWNER_BOOTSTRAP_SETTINGS_DESCRIPTION =
  "Owner Bootstrap disable flag — written automatically when the ENV-based owner bootstrap completes. Bootstrap never runs again while this row exists.";

/** Value stored in audit `details.mechanism` so entries are self-describing. */
export const OWNER_BOOTSTRAP_MECHANISM = "env-bootstrap";

/**
 * Database-backed attempt bound for the bootstrap endpoint (per client IP).
 * The secret itself is >= 32 chars, so this is defense in depth against
 * probing, not the primary control. Stored in the EXISTING `rate_limits`
 * table (same storage Better Auth uses) with a distinct key namespace.
 */
export const OWNER_BOOTSTRAP_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const OWNER_BOOTSTRAP_RATE_LIMIT_MAX_ATTEMPTS = 5;
const OWNER_BOOTSTRAP_RATE_LIMIT_KEY = "/api/owner-bootstrap";

export type OwnerBootstrapRefusal =
  | "account_not_found"
  | "phone_mismatch"
  | "email_not_verified"
  | "target_suspended"
  | "target_not_customer"
  | "owner_already_exists";

export type OwnerBootstrapOutcome =
  | { status: "promoted"; maskedEmail: string }
  | { status: "already_owner" }
  | { status: "disabled" }
  | { status: "refused"; reason: OwnerBootstrapRefusal };

export type OwnerBootstrapInput = {
  /** Canonical owner email (trimmed + lowercased) from OWNER_EMAIL. */
  ownerEmail: string;
  /** Canonical E.164 owner phone (normalizePhone output) from OWNER_PHONE. */
  ownerPhone: string;
};

/**
 * Engine-enforced WHERE conditions of the promotion UPDATE — the final,
 * authoritative re-check that runs ATOMICALLY against the row at write time,
 * no matter what any TypeScript battery saw earlier:
 *
 * - the exact row read moments earlier (`id`), addressed by the CONFIGURED
 *   email (a moved identity is never promoted);
 * - exact configured email AND canonical phone;
 * - `email_verified = 1`;
 * - `role = 'customer'` (the script's original guard);
 * - not actively suspended: `banned = 0` OR an expired ban
 *   (`ban_expires IS NOT NULL AND ban_expires <= now`; `ban_expires` is a
 *   seconds-precision epoch column, matching the TypeScript suspension rule).
 *
 * Exported so the contract tests execute THIS EXACT clause (single source of
 * truth) against every adversarial row state.
 */
export function ownerPromotionGuardConditions(
  freshId: string,
  input: OwnerBootstrapInput,
  now: Date,
): Array<SQL | undefined> {
  return [
    eq(users.id, freshId),
    eq(users.email, input.ownerEmail),
    eq(users.phone, input.ownerPhone),
    eq(users.emailVerified, true),
    eq(users.role, "customer"),
    or(
      eq(users.banned, false),
      and(isNotNull(users.banExpires), lte(users.banExpires, now)),
    ),
  ];
}

type OwnerBootstrapOptions = {
  /** Injectable clock (tests); defaults to the current time. */
  now?: Date;
};

/* ------------------------------------------------------------------ */
/* Disable flag                                                        */
/* ------------------------------------------------------------------ */

/** Reads the write-once disable flag; null while bootstrap is armed. */
export async function readOwnerBootstrapCompletedAt(
  db: Database,
): Promise<string | null> {
  const rows = await db
    .select({ value: siteSettings.value })
    .from(siteSettings)
    .where(eq(siteSettings.key, OWNER_BOOTSTRAP_SETTINGS_KEY))
    .limit(1);
  return rows[0]?.value ?? null;
}

/* ------------------------------------------------------------------ */
/* Rate limiting (existing rate_limits table, DB-backed)               */
/* ------------------------------------------------------------------ */

/**
 * Sliding-window attempt bound for one client identifier. Identifiers are
 * platform-verified client IPs resolved by the route layer; the key
 * namespace is distinct from Better Auth's.
 *
 * Concurrency: the whole decision is ONE atomic upsert statement. The
 * counter is incremented from the STORED value inside the statement, so
 * concurrent requests can never lose an update (read-then-write), collide
 * on the unique key (plain INSERT), or double-count. The `setWhere` leaves
 * the row untouched once the cap is reached inside the window — an empty
 * RETURNING therefore signals "blocked", and the preserved `last_request`
 * marks the start of the window for the retry-after computation. The
 * counter restarts on the first request after the window expires.
 */
export async function enforceOwnerBootstrapRateLimit(
  db: Database,
  identifier: string,
  now: number,
): Promise<{ ok: true } | { ok: false; retryAfterSeconds: number }> {
  const key = `${identifier}|${OWNER_BOOTSTRAP_RATE_LIMIT_KEY}`;
  const windowMs = OWNER_BOOTSTRAP_RATE_LIMIT_WINDOW_MS;
  const maxAttempts = OWNER_BOOTSTRAP_RATE_LIMIT_MAX_ATTEMPTS;

  const [row] = await db
    .insert(rateLimits)
    .values({ key, count: 1, lastRequest: now })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`CASE WHEN ${now} - ${rateLimits.lastRequest} >= ${windowMs} THEN 1 ELSE ${rateLimits.count} + 1 END`,
        lastRequest: now,
      },
      /* Touch the row only while the window expired (reset) or the caller
       * is still under the cap. Once the cap is reached inside the window
       * this WHERE fails, the row keeps its old last_request, and RETURNING
       * emits nothing — which is the blocked verdict below. */
      setWhere: or(
        sql`${now} - ${rateLimits.lastRequest} >= ${windowMs}`,
        sql`${rateLimits.count} < ${maxAttempts}`,
      ),
    })
    .returning({ count: rateLimits.count });

  /* Updated rows always report a count <= maxAttempts here; a missing row
   * means the DO UPDATE was skipped → cap reached, window still open. */
  if (!row || row.count > maxAttempts) {
    const [existing] = await db
      .select({ lastRequest: rateLimits.lastRequest })
      .from(rateLimits)
      .where(eq(rateLimits.key, key))
      .limit(1);
    const windowStart = existing?.lastRequest ?? now;
    return {
      ok: false,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((windowMs - (now - windowStart)) / 1000),
      ),
    };
  }

  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Audit helpers (INSERT-only, admin-management conventions)           */
/* ------------------------------------------------------------------ */

type RefusalAuditInput = {
  reason: OwnerBootstrapRefusal;
  now: Date;
  configuredEmail: string;
  target: User | null;
};

function refusalAuditValues(input: RefusalAuditInput) {
  return {
    action: ADMIN_AUDIT_ACTIONS.ownerBootstrapRefused,
    actorId: null,
    targetUserId: input.target?.id ?? null,
    details: JSON.stringify({
      reason: input.reason,
      configuredEmail: input.configuredEmail,
      targetEmail: input.target?.email ?? null,
      targetName: input.target?.name ?? null,
      mechanism: OWNER_BOOTSTRAP_MECHANISM,
    }),
  };
}

/**
 * Records a refusal of a SECRET-AUTHENTICATED bootstrap attempt. Only
 * reachable with the correct one-time secret, so these rows are operator
 * actions worth seeing in the trail; unauthenticated probes are handled by
 * the rate limiter + uniform 401 and never touch the audit log.
 * Audit-write failures never mask the refusal itself.
 */
async function writeRefusalAudit(
  db: Database,
  input: RefusalAuditInput,
): Promise<void> {
  try {
    await db.insert(adminAuditLogs).values(refusalAuditValues(input));
  } catch (error) {
    console.error(
      "[owner-bootstrap] refusal audit write failed:",
      error instanceof Error ? error.message : error,
    );
  }
}

/* ------------------------------------------------------------------ */
/* Promotion                                                           */
/* ------------------------------------------------------------------ */

/**
 * Heals a missing disable flag for an account that is ALREADY the owner
 * (e.g. the row was removed manually). Runs the flag insert and its audit
 * row in one transaction; a no-op when the flag already exists.
 */
async function ensureCompletedFlag(
  db: Database,
  target: User,
  now: Date,
): Promise<void> {
  await db.transaction(async (tx) => {
    const existing = await tx
      .select({ key: siteSettings.key })
      .from(siteSettings)
      .where(eq(siteSettings.key, OWNER_BOOTSTRAP_SETTINGS_KEY))
      .limit(1);
    if (existing.length > 0) return;

    await tx
      .insert(siteSettings)
      .values({
        key: OWNER_BOOTSTRAP_SETTINGS_KEY,
        value: now.toISOString(),
        description: OWNER_BOOTSTRAP_SETTINGS_DESCRIPTION,
        updatedBy: target.id,
      })
      /* A concurrent already-owner invocation could have healed the flag
       * between our check and this insert — never crash on the PK. */
      .onConflictDoNothing({ target: siteSettings.key });
    await tx.insert(adminAuditLogs).values({
      action: ADMIN_AUDIT_ACTIONS.ownerBootstrapCompleted,
      actorId: target.id,
      targetUserId: target.id,
      details: JSON.stringify({
        targetEmail: target.email,
        targetName: target.name,
        actorEmail: target.email,
        status: "already_owner",
        mechanism: OWNER_BOOTSTRAP_MECHANISM,
      }),
    });
  });
}

/**
 * Runs the full bootstrap battery and, when every precondition holds,
 * promotes the configured account to `owner` inside ONE transaction:
 * fresh re-validation of every precondition + scoped role update + immutable
 * audit row + disable flag.
 *
 * TOCTOU hardening: the pre-transaction battery (steps 2–6) only classifies
 * and audits the friendly refusal reasons; INSIDE the transaction every
 * precondition is re-validated against a freshly read row, and the final
 * UPDATE re-encodes all of them in its WHERE clause. A concurrent profile
 * update, suspension, role change or deletion can therefore never slip
 * between "validated" and "promoted" — the database engine refuses the
 * write itself.
 *
 * Idempotency: the disable flag (checked first) and the
 * `role = 'customer'` guard in the UPDATE make re-execution impossible —
 * a second call answers `disabled` without writing anything.
 */
export async function runOwnerBootstrap(
  db: Database,
  input: OwnerBootstrapInput,
  options?: OwnerBootstrapOptions,
): Promise<OwnerBootstrapOutcome> {
  const now = options?.now ?? new Date();

  /* 1. Self-disable (requirement: disable bootstrap after success). The
   * flag wins even if the owner role was later changed by other means. */
  const completedAt = await readOwnerBootstrapCompletedAt(db);
  if (completedAt !== null) {
    return { status: "disabled" };
  }

  /* 2. The target must already exist (registered through the public form). */
  const rows = await db
    .select()
    .from(users)
    .where(eq(users.email, input.ownerEmail))
    .limit(1);
  const target = rows[0];

  if (!target) {
    await writeRefusalAudit(db, {
      reason: "account_not_found",
      now,
      configuredEmail: input.ownerEmail,
      target: null,
    });
    return { status: "refused", reason: "account_not_found" };
  }

  /* 3. Role gate. Same-account idempotency: already owner → heal the flag
   * (if it was lost) and answer already_owner instead of erroring. */
  if (target.role === "owner") {
    await ensureCompletedFlag(db, target, now);
    return { status: "already_owner" };
  }
  if (target.role !== "customer") {
    await writeRefusalAudit(db, {
      reason: "target_not_customer",
      now,
      configuredEmail: input.ownerEmail,
      target,
    });
    return { status: "refused", reason: "target_not_customer" };
  }

  /* 4. Exact phone match (requirement 4). Stored phones are canonical
   * (normalizePhone was applied at registration/profile update); the
   * configured value is canonicalized by the config layer, so
   * "01929143911" and "+8801929143911" are both accepted spellings of the
   * same number. A NULL stored phone never matches. */
  if (target.phone === null || target.phone !== input.ownerPhone) {
    await writeRefusalAudit(db, {
      reason: "phone_mismatch",
      now,
      configuredEmail: input.ownerEmail,
      target,
    });
    return { status: "refused", reason: "phone_mismatch" };
  }

  /* 5. Email verification completed — the OTP system remains the gate. */
  if (!target.emailVerified) {
    await writeRefusalAudit(db, {
      reason: "email_not_verified",
      now,
      configuredEmail: input.ownerEmail,
      target,
    });
    return { status: "refused", reason: "email_not_verified" };
  }

  /* 6. Not actively suspended (same rule as Admin Management promotion). */
  const suspended =
    target.banned &&
    (target.banExpires === null || target.banExpires.getTime() > now.getTime());
  if (suspended) {
    await writeRefusalAudit(db, {
      reason: "target_suspended",
      now,
      configuredEmail: input.ownerEmail,
      target,
    });
    return { status: "refused", reason: "target_suspended" };
  }

  /* 7. Atomic promotion. @libsql/client transactions run in "write" mode
   * (BEGIN IMMEDIATE) — the write lock is held from the start, so the fresh
   * read below sees the latest committed state and no concurrent writer can
   * interleave between the re-validation and the UPDATE. The WHERE clause of
   * the UPDATE is the final, engine-enforced re-check regardless. */
  return db.transaction(async (tx): Promise<OwnerBootstrapOutcome> => {
    /* Re-read by the CONFIGURED email — whoever matches the configuration
     * NOW is the candidate; the pre-transaction lookup is never trusted
     * past the classification step. */
    const [fresh] = await tx
      .select()
      .from(users)
      .where(eq(users.email, input.ownerEmail))
      .limit(1);

    if (!fresh) {
      /* The account vanished between the lookup and the transaction. */
      await tx
        .insert(adminAuditLogs)
        .values(
          refusalAuditValues({
            reason: "account_not_found",
            now,
            configuredEmail: input.ownerEmail,
            target: null,
          }),
        );
      return { status: "refused", reason: "account_not_found" };
    }

    /* Already the owner (concurrent promotion won, or the role was set by
     * another mechanism): heal a missing flag exactly like the pre-transaction
     * path — flag + `status: "already_owner"` audit — and never promote twice. */
    if (fresh.role === "owner") {
      const [flag] = await tx
        .select({ key: siteSettings.key })
        .from(siteSettings)
        .where(eq(siteSettings.key, OWNER_BOOTSTRAP_SETTINGS_KEY))
        .limit(1);
      if (!flag) {
        await tx
          .insert(siteSettings)
          .values({
            key: OWNER_BOOTSTRAP_SETTINGS_KEY,
            value: now.toISOString(),
            description: OWNER_BOOTSTRAP_SETTINGS_DESCRIPTION,
            updatedBy: fresh.id,
          })
          .onConflictDoNothing({ target: siteSettings.key });
        await tx.insert(adminAuditLogs).values({
          action: ADMIN_AUDIT_ACTIONS.ownerBootstrapCompleted,
          actorId: fresh.id,
          targetUserId: fresh.id,
          details: JSON.stringify({
            targetEmail: fresh.email,
            targetName: fresh.name,
            actorEmail: fresh.email,
            status: "already_owner",
            mechanism: OWNER_BOOTSTRAP_MECHANISM,
          }),
        });
      }
      return { status: "already_owner" };
    }

    /* --- Re-validation of every precondition on the fresh row. ---------- */
    if (fresh.role !== "customer") {
      await tx
        .insert(adminAuditLogs)
        .values(
          refusalAuditValues({
            reason: "target_not_customer",
            now,
            configuredEmail: input.ownerEmail,
            target: fresh,
          }),
        );
      return { status: "refused", reason: "target_not_customer" };
    }

    if (fresh.phone === null || fresh.phone !== input.ownerPhone) {
      await tx
        .insert(adminAuditLogs)
        .values(
          refusalAuditValues({
            reason: "phone_mismatch",
            now,
            configuredEmail: input.ownerEmail,
            target: fresh,
          }),
        );
      return { status: "refused", reason: "phone_mismatch" };
    }

    if (!fresh.emailVerified) {
      await tx
        .insert(adminAuditLogs)
        .values(
          refusalAuditValues({
            reason: "email_not_verified",
            now,
            configuredEmail: input.ownerEmail,
            target: fresh,
          }),
        );
      return { status: "refused", reason: "email_not_verified" };
    }

    const freshSuspended =
      fresh.banned &&
      (fresh.banExpires === null ||
        fresh.banExpires.getTime() > now.getTime());
    if (freshSuspended) {
      await tx
        .insert(adminAuditLogs)
        .values(
          refusalAuditValues({
            reason: "target_suspended",
            now,
            configuredEmail: input.ownerEmail,
            target: fresh,
          }),
        );
      return { status: "refused", reason: "target_suspended" };
    }

    /* No DIFFERENT owner may exist — single-account promotion restriction. */
    const otherOwners = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, "owner"), ne(users.id, fresh.id)))
      .limit(1);
    if (otherOwners.length > 0) {
      await tx
        .insert(adminAuditLogs)
        .values(
          refusalAuditValues({
            reason: "owner_already_exists",
            now,
            configuredEmail: input.ownerEmail,
            target: fresh,
          }),
        );
      return { status: "refused", reason: "owner_already_exists" };
    }

    /* Single-row scoped UPDATE — the same guard as
     * scripts/provision-owner.mjs, extended with EVERY precondition so the
     * engine itself refuses the promotion if the row changed after our
     * read. The conditions live in ownerPromotionGuardConditions() (shared
     * with the contract tests). */
    const updated = await tx
      .update(users)
      .set({ role: "owner", updatedAt: now })
      .where(and(...ownerPromotionGuardConditions(fresh.id, input, now)))
      .returning({ id: users.id });

    if (updated.length !== 1) {
      /* The engine refused the scoped UPDATE — the row changed after our
       * in-transaction read. Re-classify without inventing a state. */
      const [reread] = await tx
        .select()
        .from(users)
        .where(eq(users.id, fresh.id))
        .limit(1);
      if (reread?.role === "owner") {
        await tx
          .insert(siteSettings)
          .values({
            key: OWNER_BOOTSTRAP_SETTINGS_KEY,
            value: now.toISOString(),
            description: OWNER_BOOTSTRAP_SETTINGS_DESCRIPTION,
            updatedBy: reread.id,
          })
          .onConflictDoNothing({ target: siteSettings.key });
        return { status: "already_owner" };
      }
      await tx
        .insert(adminAuditLogs)
        .values(
          refusalAuditValues({
            reason: "target_not_customer",
            now,
            configuredEmail: input.ownerEmail,
            target: fresh,
          }),
        );
      return { status: "refused", reason: "target_not_customer" };
    }

    await tx.insert(adminAuditLogs).values({
      action: ADMIN_AUDIT_ACTIONS.ownerBootstrapCompleted,
      actorId: fresh.id,
      targetUserId: fresh.id,
      details: JSON.stringify({
        targetEmail: fresh.email,
        targetName: fresh.name,
        actorEmail: fresh.email,
        fromRole: "customer",
        toRole: "owner",
        mechanism: OWNER_BOOTSTRAP_MECHANISM,
      }),
    });

    await tx
      .insert(siteSettings)
      .values({
        key: OWNER_BOOTSTRAP_SETTINGS_KEY,
        value: now.toISOString(),
        description: OWNER_BOOTSTRAP_SETTINGS_DESCRIPTION,
        updatedBy: fresh.id,
      })
      .onConflictDoNothing({ target: siteSettings.key });

    return { status: "promoted", maskedEmail: maskEmail(fresh.email) };
  });
}
