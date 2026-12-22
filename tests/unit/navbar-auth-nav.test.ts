// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Navbar } from "@/components/navbar";
import { dictionaries } from "@/i18n/dictionaries";

/* Navbar and LanguageSwitcher read the current URL via usePathname; outside
 * the Next.js app router the hook needs a stub. Everything else (next/link,
 * next-themes) renders its real production markup. */
vi.mock("next/navigation", () => ({ usePathname: () => "/bn" }));

/* React 19 act() environment for Testing Library updates (vitest globals
 * are disabled in this repo, so RTL's automatic cleanup registration and
 * the act flag are wired manually). */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => cleanup());

function renderNavbar(locale: "bn" | "en") {
  return render(createElement(Navbar, { locale, dict: dictionaries[locale] }));
}

/** The desktop auth entries carry `hidden md:inline-flex`; the hamburger
 * menu copies do not — used to tell the two renderings apart. */
function mobileEntry(links: HTMLElement[]): HTMLElement | undefined {
  return links.find((link) => !link.className.includes("md:inline-flex"));
}

describe("Navbar desktop auth entry points", () => {
  it("renders the Bengali Login link and Register pill with locale-prefixed hrefs", () => {
    renderNavbar("bn");

    const login = screen.getByRole("link", { name: "লগ ইন" });
    expect(login.getAttribute("href")).toBe("/bn/login");

    const register = screen.getByRole("link", { name: "নিবন্ধন করুন" });
    expect(register.getAttribute("href")).toBe("/bn/register");
    expect(register.className).toContain("rounded-full");
    expect(register.className).toContain("bg-neutral-900");
  });

  it("renders the English Login link and Register pill with locale-prefixed hrefs", () => {
    renderNavbar("en");

    const login = screen.getByRole("link", { name: "Log in" });
    expect(login.getAttribute("href")).toBe("/en/login");

    const register = screen.getByRole("link", { name: "Register" });
    expect(register.getAttribute("href")).toBe("/en/register");
    expect(register.className).toContain("rounded-full");
    expect(register.className).toContain("bg-neutral-900");
  });

  it("hides the desktop auth entries from the mobile action area", () => {
    renderNavbar("bn");

    for (const name of ["লগ ইন", "নিবন্ধন করুন"]) {
      const link = screen.getByRole("link", { name });
      expect(link.className).toContain("hidden");
      expect(link.className).toContain("md:inline-flex");
    }
  });

  it("keeps the existing navigation links unchanged", () => {
    renderNavbar("bn");

    const existing = [
      { label: "রোবট", path: "/bn/robots" },
      { label: "প্রযুক্তি", path: "/bn/technology" },
      { label: "আমাদের সম্পর্কে", path: "/bn/about" },
      { label: "যোগাযোগ", path: "/bn/contact" },
    ] as const;
    for (const { label, path } of existing) {
      const link = screen
        .getAllByRole("link", { name: label })
        .find((element) => element.getAttribute("href") === path);
      expect(link, path).toBeDefined();
    }
  });
});

describe("Navbar mobile menu auth entry points", () => {
  it("offers Login and Register inside the Bengali hamburger menu", () => {
    renderNavbar("bn");

    /* Menu closed: only the desktop entries exist. */
    expect(screen.getAllByRole("link", { name: "লগ ইন" })).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "মেনু খুলুন" }));

    const mobileLogin = mobileEntry(screen.getAllByRole("link", { name: "লগ ইন" }));
    expect(mobileLogin).toBeDefined();
    expect(mobileLogin?.getAttribute("href")).toBe("/bn/login");

    const registerLinks = screen.getAllByRole("link", { name: "নিবন্ধন করুন" });
    expect(registerLinks).toHaveLength(2);
    const mobileRegister = registerLinks.find((link) => link.className.includes("px-5"));
    expect(mobileRegister?.getAttribute("href")).toBe("/bn/register");
    expect(mobileRegister?.className).toContain("rounded-full");
    expect(mobileRegister?.className).toContain("bg-neutral-900");

    /* Selecting an entry closes the menu (existing behaviour preserved). */
    fireEvent.click(mobileLogin as HTMLElement);
    expect(screen.getAllByRole("link", { name: "লগ ইন" })).toHaveLength(1);
  });

  it("offers Login and Register inside the English hamburger menu", () => {
    renderNavbar("en");

    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));

    const mobileLogin = mobileEntry(screen.getAllByRole("link", { name: "Log in" }));
    expect(mobileLogin?.getAttribute("href")).toBe("/en/login");

    const mobileRegister = screen
      .getAllByRole("link", { name: "Register" })
      .find((link) => link.className.includes("px-5"));
    expect(mobileRegister?.getAttribute("href")).toBe("/en/register");
  });

  it("keeps the hamburger toggle behaviour (aria-expanded) unchanged", () => {
    renderNavbar("en");

    const hamburger = screen.getByRole("button", { name: "Open menu" });
    expect(hamburger.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(hamburger);
    expect(hamburger.getAttribute("aria-expanded")).toBe("true");
    expect(hamburger.getAttribute("aria-label")).toBe("Close menu");
  });
});

describe("Navigation dictionary labels", () => {
  it("uses the exact Bengali labels", () => {
    expect(dictionaries.bn.nav.login).toBe("লগ ইন");
    expect(dictionaries.bn.nav.register).toBe("নিবন্ধন করুন");
  });

  it("uses the exact English labels", () => {
    expect(dictionaries.en.nav.login).toBe("Log in");
    expect(dictionaries.en.nav.register).toBe("Register");
  });

  it("keeps the complete nav key set in both locales", () => {
    const expected = ["about", "contact", "login", "register", "robots", "technology"];
    expect(Object.keys(dictionaries.bn.nav).sort()).toEqual(expected);
    expect(Object.keys(dictionaries.en.nav).sort()).toEqual(expected);
  });
});

describe("Authentication copy remains untouched (OTP-only policy)", () => {
  it("still exposes the OTP verification copy in both locales", () => {
    for (const locale of ["bn", "en"] as const) {
      const verifyCode = dictionaries[locale].auth.verifyCode;
      for (const key of ["title", "subtitle", "submit", "resend", "unverifiedNotice", "goToDashboard"]) {
        expect(verifyCode, `${locale}.verifyCode.${key}`).toHaveProperty(key);
      }
      const errors = dictionaries[locale].auth.errors;
      for (const key of ["code_invalid", "code_expired", "code_locked", "email_not_verified", "rate_limited"]) {
        expect(errors, `${locale}.errors.${key}`).toHaveProperty(key);
      }
    }
  });

  it("keeps the unverified-login notice strings byte-identical", () => {
    expect(dictionaries.bn.auth.verifyCode.unverifiedNotice).toBe(
      "আপনার ইমেইল এখনো যাচাই করা হয়নি। আপনার ইমেইলে নতুন একটি ৬ সংখ্যার কোড পাঠানো হয়েছে।",
    );
    expect(dictionaries.en.auth.verifyCode.unverifiedNotice).toBe(
      "Your email is not verified yet. A new 6-digit verification code has been sent to your email.",
    );
  });
});
