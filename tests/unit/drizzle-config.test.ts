import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Regression tests for the drizzle.config.ts .env.local loader (L4 fix).
 *
 * The shipped loader captured the raw remainder of the line, so paste
 * artifacts silently corrupted the two database variables — a trailing
 * space/tab leaked into DATABASE_URL, and a quoted token followed by
 * whitespace kept its quotes AND the whitespace (quote stripping anchors
 * to the raw line end, not the trimmed value). The fix trims each value
 * BEFORE stripping surrounding quotes.
 *
 * File-based cases run inside a scratch CWD with a synthetic .env.local so
 * they are deterministic whether or not a developer has a real .env.local
 * in the repository root; real environment variables always win over the
 * file. Every value used here is synthetic — never a real credential.
 * DATABASE_URL / DATABASE_AUTH_TOKEN are snapshotted and restored around
 * each case so the loader side effects never leak into other suites.
 */

type DrizzleKitConfig = {
  dialect: string;
  url: string;
  authToken?: string;
};

const ENV_KEYS = ["DATABASE_URL", "DATABASE_AUTH_TOKEN"] as const;

const ORIGINAL_CWD = process.cwd();
let savedEnv: Record<string, string | undefined>;

async function importConfig(): Promise<DrizzleKitConfig> {
  vi.resetModules();
  const configModule = (await import("@/drizzle.config")) as {
    default: DrizzleKitConfig;
  };
  return configModule.default;
}

/** Read .env.local from a scratch CWD — the loader resolves it from CWD. */
function withScratchEnvFile(content: string | null): string {
  const scratch = mkdtempSync(join(tmpdir(), "drizzle-config-test-"));
  process.chdir(scratch);
  // Unset both variables so the loader path is exercised regardless of the
  // ambient shell (real environment variables always win over the file).
  vi.stubEnv("DATABASE_URL", undefined);
  vi.stubEnv("DATABASE_AUTH_TOKEN", undefined);
  if (content !== null) {
    writeFileSync(join(scratch, ".env.local"), content, "utf8");
  }
  return scratch;
}

function cleanupScratch(scratch: string | null): void {
  if (ORIGINAL_CWD !== process.cwd()) {
    process.chdir(ORIGINAL_CWD);
  }
  if (scratch) {
    rmSync(scratch, { recursive: true, force: true });
  }
}

describe("drizzle.config.ts .env.local loader (L4 fix)", () => {
  beforeEach(() => {
    savedEnv = {};
    for (const key of ENV_KEYS) {
      savedEnv[key] = process.env[key];
    }
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
  });

  it("trims a trailing space so paste artifacts cannot corrupt DATABASE_URL", async () => {
    let scratch: string | null = null;
    try {
      scratch = withScratchEnvFile("DATABASE_URL=file:./local-test.db   \n");
      const config = await importConfig();
      expect(config.url).toBe("file:./local-test.db");
      expect(config.dialect).toBe("sqlite");
    } finally {
      cleanupScratch(scratch);
    }
  });

  it("trims and unquotes a quoted DATABASE_AUTH_TOKEN followed by whitespace", async () => {
    let scratch: string | null = null;
    try {
      scratch = withScratchEnvFile(
        'DATABASE_URL=libsql://synthetic-invalid.example\nDATABASE_AUTH_TOKEN="synthetic-token"  \n',
      );
      const config = await importConfig();
      expect(config.url).toBe("libsql://synthetic-invalid.example");
      expect(config.authToken).toBe("synthetic-token");
      expect(config.dialect).toBe("turso");
    } finally {
      cleanupScratch(scratch);
    }
  });

  it("still parses clean values and whitespace around = unchanged", async () => {
    let scratch: string | null = null;
    try {
      scratch = withScratchEnvFile("DATABASE_URL = file:./local-test.db\n");
      const config = await importConfig();
      expect(config.url).toBe("file:./local-test.db");
    } finally {
      cleanupScratch(scratch);
    }
  });

  it("throws the documented error when DATABASE_URL is missing", async () => {
    let scratch: string | null = null;
    try {
      // withScratchEnvFile unsets both variables; the scratch CWD has no
      // .env.local, so nothing can supply DATABASE_URL.
      scratch = withScratchEnvFile(null);
      await expect(importConfig()).rejects.toThrow(
        "DATABASE_URL is required for drizzle-kit",
      );
    } finally {
      cleanupScratch(scratch);
    }
  });

  it("requires the auth token for remote libsql:// URLs", async () => {
    let scratch: string | null = null;
    try {
      scratch = withScratchEnvFile(null);
      vi.stubEnv("DATABASE_URL", "libsql://synthetic-invalid.example");
      vi.stubEnv("DATABASE_AUTH_TOKEN", "");
      await expect(importConfig()).rejects.toThrow(
        "DATABASE_AUTH_TOKEN is required when DATABASE_URL points to a remote libsql:// instance",
      );
    } finally {
      cleanupScratch(scratch);
    }
  });
});

describe("drizzle.config.ts dialect selection via real environment", () => {
  beforeEach(() => {
    savedEnv = {};
    for (const key of ENV_KEYS) {
      savedEnv[key] = process.env[key];
    }
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
  });

  it("selects the sqlite dialect for local file: URLs", async () => {
    vi.stubEnv("DATABASE_URL", "file:./local-test.db");
    const config = await importConfig();
    expect(config.dialect).toBe("sqlite");
    expect(config.url).toBe("file:./local-test.db");
  });

  it("selects the turso dialect for libsql:// URLs and passes the token through", async () => {
    vi.stubEnv("DATABASE_URL", "libsql://synthetic-invalid.example");
    vi.stubEnv("DATABASE_AUTH_TOKEN", "synthetic-token");
    const config = await importConfig();
    expect(config.dialect).toBe("turso");
    expect(config.url).toBe("libsql://synthetic-invalid.example");
    expect(config.authToken).toBe("synthetic-token");
  });
});
