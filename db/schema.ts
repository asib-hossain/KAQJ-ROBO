import { relations, sql } from "drizzle-orm";

import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
  type AnySQLiteColumn,
} from "drizzle-orm/sqlite-core";

/**
 * KAQJ ROBO Website — database schema (Turso / LibSQL via Drizzle ORM).
 *
 * Conventions:
 * - Primary keys are application-generated UUID strings (`crypto.randomUUID()`),
 *   which keeps ids stable across local preview storage imports and API payloads.
 * - Timestamps are stored as unix epoch seconds (`integer` + `mode: "timestamp"`),
 *   defaulting to `unixepoch()` at the database level.
 * - Money is stored in minor currency units (integer) to avoid float rounding.
 * - Free-form structured values are stored as JSON text and validated at the
 *   application layer before insertion.
 * - Security notes:
 *   - `users.role` is constrained by a database CHECK: public registration code
 *     must only ever create `customer` rows; `owner` rows are provisioned
 *     out-of-band by the Owner (scripts/provision-owner.mjs) and `admin` rows
 *     are granted ONLY through the Owner-only Admin Management API (never by
 *     any public code path). Better Auth's admin plugin is configured with
 *     `defaultRole: "customer"` so provider-created rows satisfy the CHECK.
 *   - `users.password_hash` stays reserved-but-unused: Better Auth keeps
 *     credential hashes in the `accounts.password` column (M1 decision D6).
 *     The column is never written by this codebase and must never receive
 *     plaintext.
 *   - `phone` is normalized (M1) and carries a UNIQUE index, per the Owner's
 *     2026-12-20 authorization (Section 3: "Phone number must be unique").
 *     This revises the earlier "non-unique on purpose" stance; the enumeration
 *     trade-off is documented in docs/AUTH-M1.md and the PR description.
 *   - Better Auth core tables (`sessions`, `accounts`, `verifications`) and the
 *     rate-limit table (`rate_limits`) are additive; nothing existing is
 *     dropped, retyped or renamed.
 */

const createdAtColumn = () =>
  integer("created_at", { mode: "timestamp" })
    .notNull()
    .default(sql`(unixepoch())`);

const updatedAtColumn = () =>
  integer("updated_at", { mode: "timestamp" })
    .notNull()
    .default(sql`(unixepoch())`);

const idColumn = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());

export const users = sqliteTable(
  "users",
  {
    id: idColumn(),
    email: text("email").notNull(),
    phone: text("phone"),
    name: text("name").notNull(),
    role: text("role", { enum: ["customer", "owner", "admin"] })
      .notNull()
      .default("customer"),
    passwordHash: text("password_hash"),

    /* M1 additive columns (Better Auth core user model). */
    emailVerified: integer("email_verified", { mode: "boolean" })
      .notNull()
      .default(false),
    image: text("image"),

    /* M1 additive columns (Better Auth admin plugin, decision D5). */
    banned: integer("banned", { mode: "boolean" }).notNull().default(false),
    banReason: text("ban_reason"),
    banExpires: integer("ban_expires", { mode: "timestamp" }),

    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("users_email_unique").on(table.email),
    uniqueIndex("users_phone_unique").on(table.phone),
    index("users_role_idx").on(table.role),
    check(
      "users_role_check",
      sql`${table.role} in ('customer', 'owner', 'admin')`,
    ),
  ],
);

export const robots = sqliteTable(
  "robots",
  {
    id: idColumn(),
    deviceId: text("device_id").notNull(),
    model: text("model"),
    name: text("name"),
    status: text("status", {
      enum: ["active", "inactive", "maintenance", "retired"],
    })
      .notNull()
      .default("inactive"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("robots_device_id_unique").on(table.deviceId),
    index("robots_status_idx").on(table.status),
  ],
);

/**
 * One row per (robot, user) pair. Re-pairing an existing pair flips
 * `status` back to "active" instead of inserting a duplicate row.
 */
export const robotPairings = sqliteTable(
  "robot_pairings",
  {
    id: idColumn(),
    robotId: text("robot_id")
      .notNull()
      .references(() => robots.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["active", "unpaired"] })
      .notNull()
      .default("active"),
    pairedAt: integer("paired_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    unpairedAt: integer("unpaired_at", { mode: "timestamp" }),
  },
  (table) => [
    uniqueIndex("robot_pairings_robot_user_unique").on(
      table.robotId,
      table.userId,
    ),
    index("robot_pairings_user_idx").on(table.userId),
  ],
);

/**
 * Reusable robot hardware configurations for the Owner Console profile
 * builder. `config` holds the JSON shape used by the existing preview UI:
 * { board, display, audio, touch, imu, microphone, features, pins }.
 *
 * - `version` + unique (name, version) support edit-as-new-version flows.
 * - `schemaVersion` is bumped when the config JSON shape evolves, so stored
 *   profiles can be validated for forward compatibility before use.
 * - `isTemplate` marks reusable templates; `sourceProfileId` records copy
 *   lineage for duplicated profiles.
 */
export const hardwareProfiles = sqliteTable(
  "hardware_profiles",
  {
    id: idColumn(),
    name: text("name").notNull(),
    version: integer("version").notNull().default(1),
    description: text("description"),
    config: text("config").notNull(),
    schemaVersion: integer("schema_version").notNull().default(1),
    isTemplate: integer("is_template", { mode: "boolean" })
      .notNull()
      .default(false),
    sourceProfileId: text("source_profile_id").references(
      (): AnySQLiteColumn => hardwareProfiles.id,
      { onDelete: "set null" },
    ),
    createdBy: text("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("hardware_profiles_name_version_unique").on(
      table.name,
      table.version,
    ),
    index("hardware_profiles_template_idx").on(table.isTemplate),
  ],
);

export const products = sqliteTable(
  "products",
  {
    id: idColumn(),
    sku: text("sku").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    priceMinor: integer("price_minor").notNull(),
    currency: text("currency").notNull().default("BDT"),
    stock: integer("stock").notNull().default(0),
    isActive: integer("is_active", { mode: "boolean" })
      .notNull()
      .default(true),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [uniqueIndex("products_sku_unique").on(table.sku)],
);

/**
 * `items` is a JSON snapshot of line items at order time:
 * [{ productId, sku, name, quantity, unitPriceMinor }]. Snapshots are
 * intentional — later product edits must not rewrite historical orders.
 * No payment processing happens in this database.
 */
export const orders = sqliteTable(
  "orders",
  {
    id: idColumn(),
    orderNumber: text("order_number").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    robotId: text("robot_id").references(() => robots.id, {
      onDelete: "set null",
    }),
    status: text("status", {
      enum: ["pending", "confirmed", "shipped", "delivered", "cancelled"],
    })
      .notNull()
      .default("pending"),
    items: text("items").notNull(),
    subtotalMinor: integer("subtotal_minor").notNull(),
    currency: text("currency").notNull().default("BDT"),
    notes: text("notes"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("orders_order_number_unique").on(table.orderNumber),
    index("orders_user_idx").on(table.userId),
    index("orders_status_idx").on(table.status),
  ],
);

export const firmwareReleases = sqliteTable(
  "firmware_releases",
  {
    id: idColumn(),
    version: text("version").notNull(),
    channel: text("channel", { enum: ["stable", "beta"] })
      .notNull()
      .default("stable"),
    releaseNotes: text("release_notes"),
    artifactUrl: text("artifact_url").notNull(),
    checksumSha256: text("checksum_sha256").notNull(),
    publishedAt: integer("published_at", { mode: "timestamp" }),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("firmware_releases_version_unique").on(table.version),
    index("firmware_releases_channel_idx").on(table.channel),
  ],
);

/** Current (latest) status per robot — one row per robot, keyed by robot id. */
export const deviceStatus = sqliteTable("device_status", {
  robotId: text("robot_id")
    .primaryKey()
    .references(() => robots.id, { onDelete: "cascade" }),
  batteryPercent: integer("battery_percent"),
  connectivity: text("connectivity", {
    enum: ["online", "offline", "unknown"],
  })
    .notNull()
    .default("unknown"),
  firmwareVersion: text("firmware_version"),
  uptimeSeconds: integer("uptime_seconds"),
  lastSeenAt: integer("last_seen_at", { mode: "timestamp" }),
  payload: text("payload"),
  updatedAt: updatedAtColumn(),
});

export const siteSettings = sqliteTable("site_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  description: text("description"),
  updatedBy: text("updated_by").references(() => users.id, {
    onDelete: "set null",
  }),
  updatedAt: updatedAtColumn(),
});

/**
 * M1 — Better Auth server-side session store. Revoking a session (logout,
 * ban, password reset) deletes the row, so the cookie value alone can never
 * resurrect a terminated session.
 */
export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token: text("token").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    /* Admin plugin (D5): set when the owner impersonates a customer. */
    impersonatedBy: text("impersonated_by"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("sessions_token_unique").on(table.token),
    index("sessions_user_idx").on(table.userId),
  ],
);

/**
 * M1 — one row per authentication method per user. `providerId` is
 * "credential" (holds the scrypt password hash) or "google" (holds OAuth
 * tokens). `users.password_hash` is deliberately NOT used for this.
 */
export const accounts = sqliteTable(
  "accounts",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: integer("access_token_expires_at", {
      mode: "timestamp",
    }),
    refreshTokenExpiresAt: integer("refresh_token_expires_at", {
      mode: "timestamp",
    }),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [index("accounts_user_idx").on(table.userId)],
);

/**
 * M1 — single-use tokens for email verification, email change and password
 * reset. `value` holds a hashed token; rows are consumed on use and expire.
 */
export const verifications = sqliteTable(
  "verifications",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [index("verifications_identifier_idx").on(table.identifier)],
);

/**
 * M1 — database-backed rate limiting so limits survive Vercel's
 * multi-instance serverless runtime (per-process memory would not).
 * `lastRequest` is a unix epoch in milliseconds (provider convention).
 */
export const rateLimits = sqliteTable("rate_limits", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: integer("last_request").notNull(),
});

/**
 * Admin Phase 2 — per-admin panel permissions, granted exclusively by the
 * Owner through the Admin Management API. `permissions` holds a JSON array
 * of catalog keys ("<module>.<action>") validated at the application layer
 * against lib/admin/permissions.ts; the default is `[]` — a newly promoted
 * admin can see nothing until the Owner explicitly assigns permissions.
 *
 * The row exists only for accounts whose `users.role` is `admin`. Owners
 * hold full access by role (no row needed); deleting the row never deletes
 * the user (cascade only follows the user row itself).
 */
export const adminPermissions = sqliteTable(
  "admin_permissions",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    permissions: text("permissions").notNull().default("[]"),
    /* Owner who promoted this admin (snapshot of the promotion decision). */
    grantedBy: text("granted_by").references(() => users.id, {
      onDelete: "set null",
    }),
    grantedAt: createdAtColumn(),
    /* Last Owner who edited the permission set. */
    updatedBy: text("updated_by").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedAt: updatedAtColumn(),
  },
  (table) => [index("admin_permissions_granted_by_idx").on(table.grantedBy)],
);

/**
 * Admin Phase 2 — immutable audit trail for every role and permission
 * change. Rows are INSERT-only: no code path updates or deletes them, and
 * the schema has no mutation surface. Actor/target references use
 * `on delete set null` so the trail survives account deletion; the details
 * JSON snapshots emails/names at event time to keep entries self-describing.
 */
export const adminAuditLogs = sqliteTable(
  "admin_audit_logs",
  {
    id: idColumn(),
    action: text("action").notNull(),
    actorId: text("actor_id").references(() => users.id, {
      onDelete: "set null",
    }),
    targetUserId: text("target_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    details: text("details").notNull().default("{}"),
    createdAt: createdAtColumn(),
  },
  (table) => [
    index("admin_audit_logs_target_idx").on(table.targetUserId),
    index("admin_audit_logs_created_idx").on(table.createdAt),
  ],
);

export const usersRelations = relations(users, ({ many }) => ({
  orders: many(orders),
  robotPairings: many(robotPairings),
  sessions: many(sessions),
  accounts: many(accounts),
}));

export const robotsRelations = relations(robots, ({ many }) => ({
  pairings: many(robotPairings),
  statusEntries: many(deviceStatus),
}));

export const robotPairingsRelations = relations(robotPairings, ({ one }) => ({
  robot: one(robots, {
    fields: [robotPairings.robotId],
    references: [robots.id],
  }),
  user: one(users, {
    fields: [robotPairings.userId],
    references: [users.id],
  }),
}));

export const hardwareProfilesRelations = relations(
  hardwareProfiles,
  ({ one, many }) => ({
    createdByUser: one(users, {
      fields: [hardwareProfiles.createdBy],
      references: [users.id],
    }),
    sourceProfile: one(hardwareProfiles, {
      fields: [hardwareProfiles.sourceProfileId],
      references: [hardwareProfiles.id],
      relationName: "hardware_profiles_source",
    }),
    derivedCopies: many(hardwareProfiles, {
      relationName: "hardware_profiles_source",
    }),
  }),
);

export const ordersRelations = relations(orders, ({ one }) => ({
  user: one(users, { fields: [orders.userId], references: [users.id] }),
  robot: one(robots, { fields: [orders.robotId], references: [robots.id] }),
}));

export const deviceStatusRelations = relations(deviceStatus, ({ one }) => ({
  robot: one(robots, {
    fields: [deviceStatus.robotId],
    references: [robots.id],
  }),
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, {
    fields: [sessions.userId],
    references: [users.id],
  }),
}));

export const accountsRelations = relations(accounts, ({ one }) => ({
  user: one(users, {
    fields: [accounts.userId],
    references: [users.id],
  }),
}));

export const adminPermissionsRelations = relations(adminPermissions, ({ one }) => ({
  user: one(users, {
    fields: [adminPermissions.userId],
    references: [users.id],
  }),
}));

export const adminAuditLogsRelations = relations(adminAuditLogs, ({ one }) => ({
  actor: one(users, {
    fields: [adminAuditLogs.actorId],
    references: [users.id],
    relationName: "admin_audit_logs_actor",
  }),
  targetUser: one(users, {
    fields: [adminAuditLogs.targetUserId],
    references: [users.id],
    relationName: "admin_audit_logs_target",
  }),
}));

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Robot = typeof robots.$inferSelect;
export type NewRobot = typeof robots.$inferInsert;
export type RobotPairing = typeof robotPairings.$inferSelect;
export type NewRobotPairing = typeof robotPairings.$inferInsert;
export type HardwareProfile = typeof hardwareProfiles.$inferSelect;
export type NewHardwareProfile = typeof hardwareProfiles.$inferInsert;
export type Product = typeof products.$inferSelect;
export type NewProduct = typeof products.$inferInsert;
export type Order = typeof orders.$inferSelect;
export type NewOrder = typeof orders.$inferInsert;
export type FirmwareRelease = typeof firmwareReleases.$inferSelect;
export type NewFirmwareRelease = typeof firmwareReleases.$inferInsert;
export type DeviceStatus = typeof deviceStatus.$inferSelect;
export type NewDeviceStatus = typeof deviceStatus.$inferInsert;
export type SiteSetting = typeof siteSettings.$inferSelect;
export type NewSiteSetting = typeof siteSettings.$inferInsert;
export type Session = typeof sessions.$inferSelect;
export type NewSession = typeof sessions.$inferInsert;
export type Account = typeof accounts.$inferSelect;
export type NewAccount = typeof accounts.$inferInsert;
export type Verification = typeof verifications.$inferSelect;
export type NewVerification = typeof verifications.$inferInsert;
export type AdminPermissionRow = typeof adminPermissions.$inferSelect;
export type NewAdminPermissionRow = typeof adminPermissions.$inferInsert;
export type AdminAuditLog = typeof adminAuditLogs.$inferSelect;
export type NewAdminAuditLog = typeof adminAuditLogs.$inferInsert;
