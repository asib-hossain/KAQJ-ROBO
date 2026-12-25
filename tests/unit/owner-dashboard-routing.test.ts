// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import DashboardPage from "@/app/[locale]/dashboard/page";
import LoginPage from "@/app/[locale]/login/page";

/* Owner dashboard routing fix — unit battery for the two role-aware routing
 * surfaces (Fix A: login page entry routing, Fix B: /dashboard owner guard).
 *
 * These are async server components, so each test CALLS the page function;
 * a thrown sentinel replaces next/navigation's redirect() (mirroring
 * production semantics: redirect never returns). Non-redirect results are
 * rendered through Testing Library — the same pattern as navbar tests — so
 * the (stubbed) child components are actually invoked and their props can
 * be pinned. The auth boundary modules (lib/auth/session.ts,
 * lib/auth/authorize.ts) are replaced with controllable fakes; the REAL
 * authorization logic itself is covered by authorize.test.ts and the
 * integration suites — nothing here weakens it. */

/* React 19 invokes function components as (props, legacyContext), so prop
 * assertions map mock.calls to their first argument. */
function firstArgs(mock: { mock: { calls: unknown[][] } }): unknown[] {
  return mock.mock.calls.map((call) => call[0]);
}

const mocks = vi.hoisted(() => {
  /* Sentinel thrown by the redirect stub so the pages' control flow matches
   * production: redirect() must be terminal. */
  class RedirectSentinel extends Error {
    constructor(readonly url: string) {
      super(`NEXT_REDIRECT: ${url}`);
      this.name = "RedirectSentinel";
    }
  }

  const redirectMock = vi.fn((url: string): never => {
    throw new RedirectSentinel(url);
  });

  return {
    RedirectSentinel,
    redirectMock,
    getAuthSessionMock: vi.fn(),
    isGoogleAuthEnabledMock: vi.fn(() => false),
    resolveCustomerDecisionMock: vi.fn(),
    resolveAuthenticatedUserMock: vi.fn(),
    AuthCardMock: vi.fn(
      (props: { children?: ReactNode }) => props?.children ?? null,
    ),
    LoginFormMock: vi.fn(() => null),
    AccessDeniedMock: vi.fn(() => null),
    LogoutButtonMock: vi.fn(() => null),
    CustomerDashboardMock: vi.fn(() => null),
  };
});

vi.mock("next/navigation", () => ({ redirect: mocks.redirectMock }));

vi.mock("@/lib/auth/session", () => ({
  getAuthSession: mocks.getAuthSessionMock,
  isGoogleAuthEnabled: mocks.isGoogleAuthEnabledMock,
}));

vi.mock("@/lib/auth/authorize", () => ({
  resolveCustomerDecision: mocks.resolveCustomerDecisionMock,
  resolveAuthenticatedUser: mocks.resolveAuthenticatedUserMock,
}));

vi.mock("@/components/auth/auth-card", () => ({ AuthCard: mocks.AuthCardMock }));
vi.mock("@/components/auth/login-form", () => ({ LoginForm: mocks.LoginFormMock }));
vi.mock("@/components/brand-name", () => ({
  withBrand: (text: string) => text,
}));
vi.mock("@/components/auth/access-denied", () => ({ AccessDenied: mocks.AccessDeniedMock }));
vi.mock("@/components/auth/logout-button", () => ({ LogoutButton: mocks.LogoutButtonMock }));
vi.mock("@/components/portal/customer-dashboard", () => ({
  CustomerDashboard: mocks.CustomerDashboardMock,
}));

type RenderedPage =
  | { redirected: false; url?: undefined; element: Awaited<ReturnType<typeof LoginPage>> }
  | { redirected: true; url: string; element?: undefined };

/** Calls the page; converts a thrown redirect sentinel into a result. */
async function callPage(page: Promise<unknown>): Promise<RenderedPage> {
  try {
    return { redirected: false, element: (await page) as Awaited<ReturnType<typeof LoginPage>> };
  } catch (error) {
    if (error instanceof mocks.RedirectSentinel) {
      return { redirected: true, url: error.url };
    }
    throw error;
  }
}

function loginPageCall(locale: string, next?: string) {
  return LoginPage({
    params: Promise.resolve({ locale }),
    searchParams: Promise.resolve(next ? { next } : {}),
  });
}

function dashboardPageCall(locale: string) {
  return DashboardPage({ params: Promise.resolve({ locale }) });
}

/* Minimal fixtures — the pages only read session.user.id / session.user.role
 * (Fix A) and the resolved user row role (Fix B). */
const ownerSession = {
  session: { id: "session-owner-1", userId: "u-owner-1" },
  user: { id: "u-owner-1", email: "owner@example.com", role: "owner" },
};
const customerSession = {
  session: { id: "session-customer-1", userId: "u-customer-1" },
  user: { id: "u-customer-1", email: "customer@example.com", role: "customer" },
};
const adminSession = {
  session: { id: "session-admin-1", userId: "u-admin-1" },
  user: { id: "u-admin-1", email: "admin@example.com", role: "admin" },
};

/* What resolveAuthenticatedUser() returns after re-reading users.role from
 * the database (same shape as the real helper's contract). */
const dbOwner = { userId: "u-owner-1", role: "owner", banned: false, banExpires: null };
const dbCustomer = { userId: "u-customer-1", role: "customer", banned: false, banExpires: null };
const dbAdmin = { userId: "u-admin-1", role: "admin", banned: false, banExpires: null };

/* resolveCustomerDecision() shapes (same contract as the real helper). */
const allowedCustomerDecision = {
  allow: true as const,
  userId: "u-customer-1",
  name: "Rakib Hasan",
  email: "customer@example.com",
  phone: "+8801712345678",
};
const unauthenticatedDecision = {
  allow: false as const,
  status: 401 as const,
  code: "authentication_required",
};
const suspendedDecision = {
  allow: false as const,
  status: 403 as const,
  code: "account_suspended",
};

/* React 19 act() environment for Testing Library updates (vitest globals are
 * disabled in this repo, so RTL's automatic cleanup registration and the act
 * flag are wired manually — see navbar-auth-nav.test.ts). */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => cleanup());

describe("Fix A — login page: already-authenticated routing is role-aware", () => {
  it("routes an already-authenticated Owner to the Admin Console in both locales", async () => {
    for (const locale of ["en", "bn"] as const) {
      mocks.getAuthSessionMock.mockResolvedValue(ownerSession);

      const result = await callPage(loginPageCall(locale));

      expect(result.redirected).toBe(true);
      expect(result.url).toBe(`/${locale}/admin`);
    }
  });

  it("keeps customers on the customer dashboard in both locales (unchanged)", async () => {
    for (const locale of ["en", "bn"] as const) {
      mocks.getAuthSessionMock.mockResolvedValue(customerSession);

      const result = await callPage(loginPageCall(locale));

      expect(result.redirected).toBe(true);
      expect(result.url).toBe(`/${locale}/dashboard`);
    }
  });

  it("keeps every other authenticated role (admin) on the customer dashboard", async () => {
    for (const locale of ["en", "bn"] as const) {
      mocks.getAuthSessionMock.mockResolvedValue(adminSession);

      const result = await callPage(loginPageCall(locale));

      expect(result.redirected).toBe(true);
      expect(result.url).toBe(`/${locale}/dashboard`);
    }
  });

  it("still renders the login form for unauthenticated visitors (no redirect)", async () => {
    mocks.getAuthSessionMock.mockResolvedValue(null);

    const result = await callPage(loginPageCall("en"));
    expect(result.redirected).toBe(false);
    expect(result.element).toBeDefined();

    render(result.element);

    expect(mocks.redirectMock).not.toHaveBeenCalled();
    expect(firstArgs(mocks.LoginFormMock)).toEqual([
      expect.objectContaining({ locale: "en", googleEnabled: false }),
    ]);
  });

  it("sends an already-authenticated Owner to /admin even when ?next= is present", async () => {
    mocks.getAuthSessionMock.mockResolvedValue(ownerSession);

    const result = await callPage(loginPageCall("en", "/en/dashboard"));

    expect(result.redirected).toBe(true);
    expect(result.url).toBe("/en/admin");
  });

  it("normalizes an unknown locale to the default (bn) for the Owner route", async () => {
    mocks.getAuthSessionMock.mockResolvedValue(ownerSession);

    const result = await callPage(loginPageCall("fr"));

    expect(result.redirected).toBe(true);
    expect(result.url).toBe("/bn/admin");
  });
});

describe("Fix B — /dashboard: Owner goes to the Admin Console after the guard", () => {
  it("redirects the Owner to the Admin Console in both locales", async () => {
    for (const locale of ["en", "bn"] as const) {
      mocks.resolveCustomerDecisionMock.mockResolvedValue(allowedCustomerDecision);
      mocks.resolveAuthenticatedUserMock.mockResolvedValue(dbOwner);

      const result = await callPage(dashboardPageCall(locale));

      expect(result.redirected).toBe(true);
      expect(result.url).toBe(`/${locale}/admin`);
    }
    /* One DB role re-read per request — two requests, two reads. */
    expect(mocks.resolveAuthenticatedUserMock).toHaveBeenCalledTimes(2);
  });

  it("keeps the customer dashboard unchanged for customers in both locales", async () => {
    for (const locale of ["en", "bn"] as const) {
      mocks.resolveCustomerDecisionMock.mockResolvedValue(allowedCustomerDecision);
      mocks.resolveAuthenticatedUserMock.mockResolvedValue(dbCustomer);

      const result = await callPage(dashboardPageCall(locale));
      expect(result.redirected).toBe(false);
      expect(result.element).toBeDefined();

      render(result.element);
    }

    expect(mocks.redirectMock).not.toHaveBeenCalled();
    expect(firstArgs(mocks.CustomerDashboardMock)).toEqual([
      { locale: "en" },
      { locale: "bn" },
    ]);
    expect(firstArgs(mocks.LogoutButtonMock)).toEqual([
      expect.objectContaining({ locale: "en" }),
      expect.objectContaining({ locale: "bn" }),
    ]);
  });

  it("keeps sending customers without a phone to profile completion (unchanged)", async () => {
    for (const locale of ["en", "bn"] as const) {
      mocks.resolveCustomerDecisionMock.mockResolvedValue({
        ...allowedCustomerDecision,
        phone: null,
      });
      mocks.resolveAuthenticatedUserMock.mockResolvedValue(dbCustomer);

      const result = await callPage(dashboardPageCall(locale));

      expect(result.redirected).toBe(true);
      expect(result.url).toBe(`/${locale}/complete-profile`);
    }
  });

  it("still redirects unauthenticated visitors to the login page with next (unchanged)", async () => {
    for (const locale of ["en", "bn"] as const) {
      mocks.resolveCustomerDecisionMock.mockResolvedValue(unauthenticatedDecision);

      const result = await callPage(dashboardPageCall(locale));

      expect(result.redirected).toBe(true);
      expect(result.url).toBe(`/${locale}/login?next=${encodeURIComponent(`/${locale}/dashboard`)}`);
    }
    /* The role resolution never runs — the guard decided first. */
    expect(mocks.resolveAuthenticatedUserMock).not.toHaveBeenCalled();
  });

  it("still renders the suspended 403 view for a suspended Owner (guard runs first)", async () => {
    mocks.resolveCustomerDecisionMock.mockResolvedValue(suspendedDecision);
    mocks.resolveAuthenticatedUserMock.mockResolvedValue(dbOwner);

    const result = await callPage(dashboardPageCall("en"));
    expect(result.redirected).toBe(false);
    expect(result.element).toBeDefined();

    render(result.element);

    expect(mocks.redirectMock).not.toHaveBeenCalled();
    expect(firstArgs(mocks.AccessDeniedMock)).toEqual([
      expect.objectContaining({ locale: "en", reason: "account_suspended" }),
    ]);
    expect(mocks.resolveAuthenticatedUserMock).not.toHaveBeenCalled();
  });

  it("does not redirect a non-owner admin role away from the customer dashboard", async () => {
    mocks.resolveCustomerDecisionMock.mockResolvedValue(allowedCustomerDecision);
    mocks.resolveAuthenticatedUserMock.mockResolvedValue(dbAdmin);

    const result = await callPage(dashboardPageCall("en"));
    expect(result.redirected).toBe(false);
    expect(result.element).toBeDefined();

    render(result.element);

    expect(mocks.redirectMock).not.toHaveBeenCalled();
    expect(firstArgs(mocks.CustomerDashboardMock)).toEqual([{ locale: "en" }]);
  });

  it("fails closed to the customer flow when the role cannot be resolved", async () => {
    mocks.resolveCustomerDecisionMock.mockResolvedValue(allowedCustomerDecision);
    mocks.resolveAuthenticatedUserMock.mockResolvedValue(null);

    const result = await callPage(dashboardPageCall("en"));
    expect(result.redirected).toBe(false);
    expect(result.element).toBeDefined();

    render(result.element);

    expect(mocks.redirectMock).not.toHaveBeenCalled();
    expect(firstArgs(mocks.CustomerDashboardMock)).toEqual([{ locale: "en" }]);
  });

  it("falls through to profile completion when resolution fails without a phone", async () => {
    mocks.resolveCustomerDecisionMock.mockResolvedValue({
      ...allowedCustomerDecision,
      phone: null,
    });
    mocks.resolveAuthenticatedUserMock.mockResolvedValue(null);

    const result = await callPage(dashboardPageCall("bn"));

    expect(result.redirected).toBe(true);
    expect(result.url).toBe("/bn/complete-profile");
  });
});
