import { readFileSync } from "node:fs";

import { defineConfig } from "drizzle-kit";

/**
 * Minimal .env.local loader so `npm run db:generate` / `npm run db:migrate`
 * work locally without exporting variables by hand. Real environment
 * variables always win; nothing is ever read from or written to logs here.
 * Values are trimmed first so paste artifacts (trailing spaces/tabs) can
 * never leak into DATABASE_URL / DATABASE_AUTH_TOKEN; surrounding quotes
 * are stripped afterwards, matching the Next.js env-file semantics.
 */
try {
  for (const line of readFileSync(".env.local", "utf8").split("\n")) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (match && process.env[match[1]] === undefined) {
      process.env[match[1]] = match[2].trim().replace(/^["']|["']$/g, "");
    }
  }
} catch {
  // .env.local is optional; production uses real environment variables.
}

const url = process.env.DATABASE_URL;

if (!url) {
  throw new Error(
    "DATABASE_URL is required for drizzle-kit. Set it in .env.local or the environment.",
  );
}

/**
 * Remote Turso instances (libsql://) authenticate with DATABASE_AUTH_TOKEN;
 * local file: databases do not take a token.
 */
const isTurso = url.startsWith("libsql://");
const authToken = process.env.DATABASE_AUTH_TOKEN ?? "";

if (isTurso && !authToken) {
  throw new Error(
    "DATABASE_AUTH_TOKEN is required when DATABASE_URL points to a remote libsql:// instance.",
  );
}

const tursoConfig = {
  dialect: "turso",
  schema: "./db/schema.ts",
  url,
  authToken,
  out: "./drizzle",
} as const;

const sqliteConfig = {
  dialect: "sqlite",
  schema: "./db/schema.ts",
  url,
  out: "./drizzle",
} as const;

export default defineConfig(isTurso ? tursoConfig : sqliteConfig);
