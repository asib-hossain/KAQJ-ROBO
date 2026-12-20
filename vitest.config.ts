import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

/**
 * M1 — automated test runner. Unit tests are pure; integration tests run the
 * real Better Auth server API against a scratch file database created from
 * the committed drizzle migrations (never against production).
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL(".", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    testTimeout: 30000,
  },
});
