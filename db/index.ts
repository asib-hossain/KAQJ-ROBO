import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";

import * as schema from "./schema";

/**
 * KAQJ ROBO Website — database access (server-side only).
 *
 * Exactly two environment variables are used, as decided for this milestone:
 *   - DATABASE_URL          e.g. libsql://kaqj-robo-....turso.io (or file:local.db for local dev)
 *   - DATABASE_AUTH_TOKEN   Turso auth token (remote connections only)
 *
 * The token and URL must never be hardcoded and must never reach the client
 * bundle: import this module only from server code (route handlers, server
 * actions, server components). Vercel reads both from project environment
 * variables; local development reads them from .env.local (gitignored).
 *
 * The instance is created lazily on first use so that importing this module
 * never opens a connection (and `next build` never needs a database).
 */

export type Database = ReturnType<typeof createDatabase>;
export type LibsqlClient = Client;

let databaseInstance: Database | null = null;

function createDatabase() {
  const url = process.env.DATABASE_URL;

  if (!url) {
    throw new Error(
      "DATABASE_URL is not set. Configure it in .env.local (local) or Vercel environment variables (production).",
    );
  }

  const authToken = process.env.DATABASE_AUTH_TOKEN;

  if (url.startsWith("libsql://") && !authToken) {
    throw new Error(
      "DATABASE_AUTH_TOKEN is not set. Remote libsql:// connections require an auth token.",
    );
  }

  const client = createClient({ url, authToken });

  return drizzle(client, { schema });
}

/** Returns the shared Drizzle-over-LibSQL instance, creating it on first call. */
export function getDatabase(): Database {
  databaseInstance ??= createDatabase();
  return databaseInstance;
}

export { schema };
