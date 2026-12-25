import { describe, expect, it } from "vitest";

import {
  OWNER_BOOTSTRAP_SECRET_MIN_LENGTH,
  bootstrapSecretMatches,
  isStrongBootstrapSecret,
  maskEmail,
  readOwnerBootstrapConfig,
} from "@/lib/owner-bootstrap";

/**
 * Owner Bootstrap unit suite — pure configuration/secret layer (no database).
 * The DB-facing battery lives in tests/integration/owner-bootstrap.test.ts.
 */

const STRONG_SECRET = "otb_live_4f9c1c77e2b64d0da1c3e5f7a8b9c0d2";

const validEnv = {
  OWNER_EMAIL: "  AsibHossain77@Gmail.Com  ",
  OWNER_PHONE: "01929143911",
  OWNER_BOOTSTRAP_SECRET: STRONG_SECRET,
};

describe("owner bootstrap configuration", () => {
  it("accepts a complete valid triplet and canonicalizes email + phone", () => {
    const result = readOwnerBootstrapConfig(validEnv);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.config.ownerEmail).toBe("asibhossain77@gmail.com");
      expect(result.config.ownerPhone).toBe("+8801929143911");
      expect(result.config.secret).toBe(STRONG_SECRET);
    }
  });

  it("answers not_configured (with the exact names) when any variable is blank", () => {
    for (const key of ["OWNER_EMAIL", "OWNER_PHONE", "OWNER_BOOTSTRAP_SECRET"] as const) {
      const result = readOwnerBootstrapConfig({ ...validEnv, [key]: "   " });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.reason).toBe("not_configured");
        expect(result.missing).toEqual([key]);
      }
    }
  });

  it("answers not_configured with every missing name at once", () => {
    const result = readOwnerBootstrapConfig({});
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("not_configured");
      expect(result.missing).toEqual([
        "OWNER_EMAIL",
        "OWNER_PHONE",
        "OWNER_BOOTSTRAP_SECRET",
      ]);
    }
  });

  it("refuses an email that fails the shared shape check", () => {
    const result = readOwnerBootstrapConfig({
      ...validEnv,
      OWNER_EMAIL: "not-an-email",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("invalid_email");
      expect(result.missing).toEqual([]);
    }
  });

  it("refuses phones that fail canonical normalization", () => {
    for (const phone of ["12345", "0123456789", "abc", "++8801712345678"]) {
      const result = readOwnerBootstrapConfig({
        ...validEnv,
        OWNER_PHONE: phone,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toBe("invalid_phone");
    }
  });

  it("refuses secrets shorter than the minimum length", () => {
    const short = "a".repeat(OWNER_BOOTSTRAP_SECRET_MIN_LENGTH - 1);
    expect(isStrongBootstrapSecret(short, "x@y.test", "+8801700000000")).toBe(
      false,
    );
    const result = readOwnerBootstrapConfig({
      ...validEnv,
      OWNER_BOOTSTRAP_SECRET: short,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("weak_secret");
  });

  it("refuses secrets made of a single repeated character", () => {
    expect(
      isStrongBootstrapSecret("a".repeat(40), "x@y.test", "+8801700000000"),
    ).toBe(false);
  });

  it("refuses secrets derived from placeholder phrases even at full length", () => {
    expect(
      isStrongBootstrapSecret(
        "owner-bootstrap-secret-owner-bootstrap-secret",
        "x@y.test",
        "+8801700000000",
      ),
    ).toBe(false);
    expect(
      isStrongBootstrapSecret(
        "changeme-changeme-changeme-changeme-changeme",
        "x@y.test",
        "+8801700000000",
      ),
    ).toBe(false);
  });

  it("refuses secrets embedding the owner email or phone", () => {
    expect(
      isStrongBootstrapSecret(
        `${STRONG_SECRET}-asibhossain77@gmail.com`,
        "asibhossain77@gmail.com",
        "+8801929143911",
      ),
    ).toBe(false);
    expect(
      isStrongBootstrapSecret(
        `${STRONG_SECRET}-8801929143911`,
        "asibhossain77@gmail.com",
        "+8801929143911",
      ),
    ).toBe(false);
  });

  it("accepts openssl-rand-style values", () => {
    /* Same shape as `openssl rand -base64 32` output. */
    expect(
      isStrongBootstrapSecret(
        "L0cRaZy9vF3pTq2wX8kN5jH7bD1mS4gU6yE0iA2oC9s=",
        "asibhossain77@gmail.com",
        "+8801929143911",
      ),
    ).toBe(true);
  });
});

describe("bootstrapSecretMatches (constant-time comparison)", () => {
  it("accepts the exact configured secret", () => {
    expect(bootstrapSecretMatches(STRONG_SECRET, STRONG_SECRET)).toBe(true);
  });

  it("rejects a different secret, an empty one, and unequal lengths without throwing", () => {
    expect(bootstrapSecretMatches("wrong-value", STRONG_SECRET)).toBe(false);
    expect(bootstrapSecretMatches("", STRONG_SECRET)).toBe(false);
    expect(bootstrapSecretMatches(STRONG_SECRET.slice(0, 10), STRONG_SECRET)).toBe(
      false,
    );
    expect(bootstrapSecretMatches(`${STRONG_SECRET}-extra`, STRONG_SECRET)).toBe(
      false,
    );
  });
});

describe("maskEmail", () => {
  it("keeps only the first two local characters and the domain", () => {
    expect(maskEmail("asibhossain77@gmail.com")).toBe(
      "as***********@gmail.com",
    );
  });

  it("handles very short local parts", () => {
    expect(maskEmail("a@b.co")).toBe("a**@b.co");
  });

  it("never emits anything for values without a domain", () => {
    expect(maskEmail("nodomain")).toBe("***");
  });
});
