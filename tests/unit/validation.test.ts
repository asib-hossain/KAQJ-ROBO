import { describe, expect, it } from "vitest";

import { validateRegistration, validateProfilePhone } from "@/lib/auth/validation";

const VALID = {
  name: "Asib Hossain",
  email: "Customer@Example.com",
  phone: "01712345678",
  password: "passw0rd1",
  confirmPassword: "passw0rd1",
};

describe("validateRegistration", () => {
  it("accepts and normalizes a valid payload", () => {
    const result = validateRegistration(VALID);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.email).toBe("customer@example.com");
      expect(result.phone).toBe("+8801712345678");
      expect(result.name).toBe("Asib Hossain");
    }
  });

  it("rejects missing required fields with specific codes", () => {
    const result = validateRegistration({});
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("validation_failed");
      expect(result.errors.name).toBe("name_required");
      expect(result.errors.email).toBe("email_required");
      expect(result.errors.phone).toBe("phone_required");
      expect(result.errors.password).toBe("password_required");
      expect(result.errors.confirmPassword).toBe("confirm_password_required");
    }
  });

  it("rejects invalid email formats", () => {
    const result = validateRegistration({ ...VALID, email: "not-an-email" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.email).toBe("email_invalid");
  });

  it("rejects invalid phone formats", () => {
    const result = validateRegistration({ ...VALID, phone: "123" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.phone).toBe("phone_invalid");
  });

  it("rejects short passwords", () => {
    const result = validateRegistration({ ...VALID, password: "a1b2", confirmPassword: "a1b2" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.password).toBe("password_too_short");
  });

  it("rejects passwords without letters or digits", () => {
    const result = validateRegistration({ ...VALID, password: "abcdefgh", confirmPassword: "abcdefgh" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.password).toBe("password_weak");
    const result2 = validateRegistration({ ...VALID, password: "12345678", confirmPassword: "12345678" });
    expect(result2.ok).toBe(false);
    if (!result2.ok) expect(result2.errors.password).toBe("password_weak");
  });

  it("rejects mismatched password confirmation", () => {
    const result = validateRegistration({ ...VALID, confirmPassword: "different1" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.confirmPassword).toBe("password_mismatch");
  });

  it("rejects oversized names", () => {
    const result = validateRegistration({ ...VALID, name: "x".repeat(81) });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.name).toBe("name_too_long");
  });

  it("never trusts non-string input", () => {
    const result = validateRegistration({
      name: 42,
      email: { evil: true },
      phone: null,
      password: true,
      confirmPassword: undefined,
    });
    expect(result.ok).toBe(false);
  });
});

describe("validateProfilePhone", () => {
  it("normalizes valid input", () => {
    expect(validateProfilePhone(" 01712-345678 ")).toEqual({ ok: true, phone: "+8801712345678" });
  });
  it("rejects invalid input", () => {
    expect(validateProfilePhone("abc").ok).toBe(false);
    expect(validateProfilePhone("").ok).toBe(false);
  });
});
