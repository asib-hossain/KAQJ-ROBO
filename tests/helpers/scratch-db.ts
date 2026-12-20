import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createClient } from "@libsql/client";

/**
 * M1 — scratch database helper. Applies the committed drizzle migrations
 * (0000 + 0001) to a throwaway file database, exactly as `npm run db:migrate`
 * would, but never touching production.
 */
export async function createScratchDatabase(): Promise<{
  dbPath: string;
  client: ReturnType<typeof createClient>;
}> {
  const dir = mkdtempSync(join(tmpdir(), "kaqj-auth-m1-"));
  const dbPath = join(dir, "scratch.db");
  const client = createClient({ url: `file:${dbPath}` });

  const drizzleDir = join(process.cwd(), "drizzle");
  const migrationFiles = readdirSync(drizzleDir)
    .filter((file) => file.endsWith(".sql"))
    .sort();

  for (const file of migrationFiles) {
    const sql = readFileSync(join(drizzleDir, file), "utf8");
    for (const statement of sql.split("--> statement-breakpoint")) {
      const trimmed = statement.trim();
      if (trimmed) {
        await client.execute(trimmed);
      }
    }
  }

  return { dbPath, client };
}

export const TEST_SECRET = "m1-integration-test-secret-0123456789abcdef-m1";
