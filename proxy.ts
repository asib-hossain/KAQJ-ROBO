import { NextResponse, type NextRequest } from "next/server";

import { defaultLocale, locales } from "@/i18n/config";

/**
 * Locale routing proxy (D1: Bengali default).
 *
 * Locale-less paths (e.g. "/" or "/robots") are rewritten to the default
 * locale (`/bn/...`) so the root answers HTTP 200 directly with Bengali
 * content, while all in-app links use explicit `/bn` / `/en` paths.
 *
 * Next.js 16 convention: this file is `proxy.ts` (the former `middleware.ts`).
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const pathnameHasLocale = locales.some(
    (locale) => pathname === `/${locale}` || pathname.startsWith(`/${locale}/`),
  );

  if (pathnameHasLocale) return NextResponse.next();

  const url = request.nextUrl.clone();
  url.pathname = `/${defaultLocale}${pathname === "/" ? "" : pathname}`;
  return NextResponse.rewrite(url);
}

export default proxy;

export const config = {
  matcher: [
    // Skip API routes, Next internals and any file (paths containing a dot).
    "/((?!api|_next/static|_next/image|favicon.ico|icon.svg|robots.txt|sitemap.xml|.*\\..*).*)",
  ],
};
