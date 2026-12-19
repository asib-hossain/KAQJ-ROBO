/**
 * Turso connection verification (no credentials are ever printed).
 *
 * Usage: DATABASE_URL=... DATABASE_AUTH_TOKEN=... npm run db:ping
 * (.env.local is read automatically when the variables are not exported.)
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
  // .env.local is optional.
}

const url = process.env.DATABASE_URL;

if (!url) {
  console.error("db:ping — DATABASE_URL is not set.");
  process.exit(1);
}

const authToken = process.env.DATABASE_AUTH_TOKEN;

if (url.startsWith("libsql://") && !authToken) {
  console.error(
    "db:ping — DATABASE_AUTH_TOKEN is not set. Paste the Turso token into .env.local (gitignored) or export it.",
  );
  process.exit(1);
}

const safeTarget = url.startsWith("libsql://")
  ? "remote Turso instance (URL details hidden)"
  : `local database (${url})`;

try {
  const client = createClient({ url, authToken });
  const result = await client.execute("SELECT 1 AS ok, unixepoch() AS now");
  const row = result.rows[0];
  console.log(
    `db:ping — connected to ${safeTarget}: SELECT 1 -> ${row.ok}, server unixepoch -> ${row.now}`,
  );
  process.exit(0);
} catch (error) {
  console.error(
    `db:ping — connection to ${safeTarget} failed: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
}
