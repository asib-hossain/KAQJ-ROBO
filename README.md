# KAQJ ROBO — Website

KAQJ ROBO is the robotics division of KAQJ, creating innovative robots, intelligent machines, and AI-powered companions to build a smarter future through technology and innovation.

> This repository contains **only the Website**. The robot firmware/OS lives in a separate repository (`KAQJ-ROBO-MINI-OS`). The legacy `kaqj-qubi` repository stays unchanged (D9). Website and OS code, dependencies and build environments are never merged.

## Status — W1: Website Foundation

Implemented in this milestone:

- Next.js (App Router) + TypeScript + Tailwind CSS v4 scaffold, Vercel-ready
- Bilingual foundation: **Bengali default (`/bn`)** + English (`/en`) (D1), type-enforced dictionaries
- Fonts: **Outfit** (display) + **Inter** (body) for English (D2), **Mina** for Bengali (D3) — all SIL Open Font License, self-hosted at build time via `next/font`
- Dark/Light mode (class-based, dark default — provisional D10)
- Navbar (sticky, responsive, mobile menu), Language switcher, Theme toggle, minimal Footer
- Minimal typography-led homepage hero stub (W2 replaces it with the real homepage)
- Route stubs: `/robots`, `/technology`, `/about`, `/contact` (email link per D4)
- Locale proxy (`/` serves Bengali content directly, HTTP 200; `/bn`, `/en` routes), localized `<html lang>`, 404 page

Not in W1 (per plan): real homepage content (W2), product data & pre-order flow (W2/W3), customer accounts/dashboard, admin panel, robot pairing, firmware management — architecture hooks are documented, nothing is implemented early.

## Getting started

```bash
npm install
npm run dev     # http://localhost:3000 (root serves Bengali; /bn and /en routes)
npm run build   # production build
npm run lint
```

## Project structure

```
app/
  [locale]/            # bn (default) and en routes
    layout.tsx         # fonts, theme provider, navbar/footer
    page.tsx           # homepage stub (W2 replaces)
    robots|technology|about|contact/page.tsx   # stubs
    not-found.tsx
  icon.svg             # brand mark
  globals.css          # Tailwind v4, theme tokens, provisional featured gradients
components/           # navbar, footer, theme provider/toggle, language switcher, placeholder
i18n/                 # locale config + typed dictionaries (bn is the source shape)
lib/site.ts           # site constants (contact email — D4)
proxy.ts              # locale rewrite (Next.js 16 proxy convention)
```

## Owner decisions applied (W1)

| Decision | Choice |
| --- | --- |
| D1 | Bengali is the default language (`/bn`) |
| D2 | Outfit + Inter for English typography |
| D3 | Mina for Bengali typography |
| D4 | Email link for initial contact |
| D5 | No analytics |
| D6 | Custom domain later (metadata/robots.txt deferred until then) |
| D7 | Product line: QUBI + ERA |
| D8 | Featured gradients provisional until design review |
| D9 | Legacy `kaqj-qubi` repository unchanged |

Fonts: Mina (Suman Bhandary, Natanael Gama, Mooniak; weights 400/700), Outfit and Inter — each verified as SIL OFL via the google/fonts repository; loaded and self-hosted by `next/font/google` (no external runtime requests).

Featured gradient tokens (provisional, D8) are defined in `app/globals.css`: blue-purple, violet-pink, orange-red, emerald-blue. They are used only in the featured accent; all other surfaces stay neutral black/white.

## Deployment (Vercel — P4)

The project is Vercel-ready with zero configuration (Next.js App Router):

1. Repository: `asib-hossain/KAQJ-ROBO` (this repo, branch `main`).
2. In Vercel: **Add New → Project → Import** the repository.
3. Framework preset: Next.js (auto-detected). Build command `next build`. No environment variables are required for W1.
4. Custom domain can be attached later (D6).

## Placeholders & limitations (W1)

- Homepage hero copy and route stub copy are provisional; real content lands in W2/W3.
- Contact email uses the Owner's public email (`asib.contact.bd@gmail.com`) until a domain email exists (D6).
- Dark theme as default is provisional (D10 — confirm or switch to `system`).
- `package-lock.json` is generated locally by `npm install`; it is not tracked in W1. Commit it from a full clone when convenient.
- No robot images yet — QUBI/ERA visuals are needed for the W2 showcase (Owner to provide photos or approve generated concepts).
