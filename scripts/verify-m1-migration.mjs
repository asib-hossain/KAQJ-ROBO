#!/usr/bin/env node
/**
 * M1 — migration verification on a scratch file database (plan Section 11.3).
 * Applies the committed migrations to a throwaway DB and asserts:
 * - the users table gained the M1 additive columns;
 * - the four new auth tables exist;
 * - the users_role_check constraint survived unchanged;
 * - no existing table lost anything (row counts are zero in scratch anyway).
 * Read-only after applying; never touches production.
 */
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createClient } from "@libsql/client";

const dir = mkdtempSync(join(tmpdir(), "kaqj-m1-verify-"));
const dbPath = join(dir, "scratch.db");
const client = createClient({ url: `file:${dbPath}` });

const drizzleDir = join(process.cwd(), "drizzle");
const files = readdirSync(drizzleDir).filter((f) => f.endsWith(".sql")).sort();
for (const file of files) {
  const sql = readFileSync(join(drizzleDir, file), "utf8");
  for (const statement of sql.split("--> statement-breakpoint")) {
    if (statement.trim()) await client.execute(statement.trim());
  }
}
console.log(`applied ${files.length} migration files to scratch ${dbPath}`);

let failures = 0;
const check = (name, ok) => {
  console.log(`${ok ? "PASS" : "FAIL"} — ${name}`);
  if (!ok) failures += 1;
};

const tableInfo = await client.execute("PRAGMA table_info(users)");
const columns = tableInfo.rows.map((r) => r.name);
for (const col of ["email_verified", "image", "banned", "ban_reason", "ban_expires"]) {
  check(`users.${col} exists`, columns.includes(col));
}
check("users.id/email/phone/name/role/password_hash intact",
  ["id", "email", "phone", "name", "role", "password_hash", "created_at", "updated_at"]
    .every((c) => columns.includes(c)));

const master = await client.execute(
  "SELECT name, sql FROM sqlite_master WHERE type='table'",
);
const tables = master.rows.map((r) => r.name);
for (const t of ["sessions", "accounts", "verifications", "rate_limits"]) {
  check(`table ${t} exists`, tables.includes(t));
}
for (const t of ["users", "robots", "robot_pairings", "hardware_profiles", "products", "orders", "firmware_releases", "device_status", "site_settings"]) {
  check(`existing table ${t} present`, tables.includes(t));
}

const usersSql = String(master.rows.find((r) => r.name === "users").sql);
check("users_role_check survived unchanged", usersSql.includes("users_role_check") && usersSql.includes("('customer', 'owner')"));

const indexes = (await client.execute("SELECT name FROM sqlite_master WHERE type='index'")).rows.map((r) => r.name);
for (const idx of ["users_email_unique", "users_phone_unique", "users_role_idx", "sessions_token_unique", "sessions_user_idx", "accounts_user_idx", "verifications_identifier_idx", "rate_limits_key_unique"]) {
  check(`index ${idx} exists`, indexes.includes(idx));
}

let destructive = false;
for (const file of files) {
  if (files.indexOf(file) === 0) continue; /* 0000 is the original baseline */
  const sql = readFileSync(join(drizzleDir, file), "utf8").toUpperCase();
  if (/DROP\s+TABLE|DROP\s+COLUMN|ALTER\s+COLUMN|DELETE\s+FROM/.test(sql)) destructive = true;
}
check("no destructive statements in new migrations", !destructive);

console.log(failures === 0 ? "\nVERIFIED — all scratch migration checks green" : `\n${failures} check(s) FAILED`);
process.exit(failures === 0 ? 0 : 1);
