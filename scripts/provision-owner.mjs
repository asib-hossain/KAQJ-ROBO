#!/usr/bin/env node
/**
 * M1 — out-of-band owner promotion (decision D3, plan Section 7.1).
 *
 * The public application NEVER grants the owner role. The only promotion
 * path is this controlled, one-time step performed by the Owner on a machine
 * holding the Turso credentials.
 *
 * Usage:
 *   OWNER_EMAIL=owner@example.com node scripts/provision-owner.mjs --confirm
 *
 * Requirements:
 * - DATABASE_URL (+ DATABASE_AUTH_TOKEN for libsql://) in the environment or
 *   .env.local — the same variables db-ping uses.
 * - The target account must already exist (register through the public form)
 *   and must have a verified email; otherwise the script refuses.
 * - `--confirm` is mandatory, so an accidental run cannot change anything.
 * - No credentials are ever printed. Output shows masked emails only.
 */

import { readFileSync } from "node:fs";

import { createClient } from "@libsql/client";

try {
  for (const line of readFileSync(".env.local", "utf8").split("\n")) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (match && process.env[match[1]] === undefined) {
      process.env[match[1]] = match[2].replace(/^["']|["']$/g, "");
    }
  }
} catch {
  // .env.local is optional; environment variables win.
}

const ownerEmail = (process.env.OWNER_EMAIL ?? "").trim().toLowerCase();
const confirm = process.argv.includes("--confirm");
const url = process.env.DATABASE_URL;
const authToken = process.env.DATABASE_AUTH_TOKEN;

const mask = (email) => {
  const [local, domain] = email.split("@");
  if (!domain) return "***";
  const head = local.slice(0, 2);
  return `${head}${"*".repeat(Math.max(local.length - 2, 2))}@${domain}`;
};

if (!url) {
  console.error("provision-owner — DATABASE_URL is not set.");
  process.exit(1);
}
if (!ownerEmail) {
  console.error("provision-owner — set OWNER_EMAIL=<the account email> (nothing else is required).");
  process.exit(1);
}
if (!confirm) {
  console.error(
    "provision-owner — dry run only. Re-run with --confirm to promote " + mask(ownerEmail) + ".",
  );
  process.exit(1);
}

const client = createClient({
  url,
  ...(url.startsWith("libsql://") && authToken ? { authToken } : {}),
});

const result = await client.execute({
  sql: "SELECT id, email, role, email_verified FROM users WHERE email = ? LIMIT 1",
  args: [ownerEmail],
});

const row = result.rows[0];
if (!row) {
  console.error(
    "provision-owner — no account found for " +
      mask(ownerEmail) +
      ". Register through the public form first, verify the email, then retry.",
  );
  process.exit(1);
}
if (row.role === "owner") {
  console.log("provision-owner — account " + mask(ownerEmail) + " is already the owner. Nothing to do.");
  process.exit(0);
}
if (!row.email_verified) {
  console.error(
    "provision-owner — the account " +
      mask(ownerEmail) +
      " has a verified email? email_verified=0. Verify the email first, then retry.",
  );
  process.exit(1);
}

await client.execute({
  sql: "UPDATE users SET role = 'owner', updated_at = unixepoch() WHERE id = ? AND role = 'customer'",
  args: [row.id],
});

const after = await client.execute({
  sql: "SELECT role FROM users WHERE id = ? LIMIT 1",
  args: [row.id],
});

if (after.rows[0]?.role === "owner") {
  console.log("provision-owner — account " + mask(ownerEmail) + " is now the owner.");
  process.exit(0);
}

console.error("provision-owner — promotion did not take effect; nothing was left half-applied.");
process.exit(1);
