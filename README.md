# OOFROBOT — Website

OOFROBOT (formerly KAQJ ROBO) is the robotics division of KAQJ, creating innovative robots, intelligent machines, and AI-powered companions to build a smarter future through technology and innovation.

> This repository contains **only the Website**. The robot firmware/OS lives in a separate repository (`OOFROBOT-MINI-OS`). The legacy `kaqj-qubi` repository stays unchanged (D9). Website and OS code, dependencies and build environments are never merged.

> **Branding**: the official brand is **OOFROBOT** (previously `KAQJ ROBO`). Robot model names (`QUBI`, `ERA`) are unchanged. All contributors and AI agents must follow [`AGENTS.md`](AGENTS.md) and [`docs/BRAND-NAMING.md`](docs/BRAND-NAMING.md).

## Status — W2: Real Homepage & Robot Showcase

W1 delivered the foundation. W2 adds the real business homepage:

- **Hero**: minimal headline + one supporting line + two CTAs above a large diptych of both robots (the two showcase portraits, reused — no extra payload). Subtle blue–purple gradient glow only (D8 provisional).
- **Robot showcase** (`#robots`, also served at `/robots`): KAQJ QUBI and KAQJ ERA — alternating image-led layouts, product name, one factual line, price state and a Pre-order button. Prices stay unannounced (`price: null` → contact-for-price mailto state) until the Owner confirms them.
- **Pre-order interaction**: a clearly disclosed, contact-based flow (no backend). A dialog collects name/email/optional message and opens the visitor's email app with a prefilled message to the approved address. The UI states explicitly that nothing is stored and no online orders are taken yet.
- **Contact section**: the approved email as a large, quiet link (D4).
- **Concept renders**: temporary AI-generated visuals, labeled on-page ("Concept render · not the final design"). They are committed as base64 text (`assets/images/*.webp.b64`) because the current repository write channel is text-only; `scripts/decode-images.mjs` (wired as `predev`/`prebuild`) decodes them into `public/robots/` and never overwrites an existing image, so a real product photo can be dropped in at any time.
- Bilingual (bn default / en at `/en`), dark default + light, responsive layouts, `next/image` optimization with `priority` on the hero.

Not in W2 (per plan): customer accounts, dashboard, admin panel, real orders/backend, robot pairing, firmware management — future milestones.

## Getting started

```bash
npm install
npm run dev     # http://localhost:3000 (root serves Bengali; /bn and /en routes)
npm run build   # production build
npm run lint
npm test        # unit + integration tests (scratch database, no network)
```

## Authentication (M1)

Customer accounts are powered by Better Auth over the existing Turso/Drizzle
stack: email/password registration with required email verification (Brevo
delivery), optional Google login in production, server-side sessions
(seven days, revocable), a fail-closed owner guard on admin surfaces and an
out-of-band owner provisioning script. See **[docs/AUTH-M1.md](docs/AUTH-M1.md)**
for environment variables, Google OAuth/Brevo setup, the owner promotion
procedure and the M2+ roadmap.

## Project structure

```
app/
  [locale]/            # bn (default) and en routes
    layout.tsx         # fonts, theme provider, navbar/footer
    page.tsx           # homepage: hero → showcase → contact (W2)
    robots/page.tsx    # QUBI + ERA showcase (W2)
    technology|about|contact/page.tsx   # stubs (W3+)
    not-found.tsx
  icon.svg             # brand mark
  globals.css          # Tailwind v4, theme tokens, provisional featured gradients
assets/images/        # *.webp.b64 concept renders (decoded at build time)
components/
  home/               # hero, robot-showcase, preorder-dialog, contact-section (W2)
  ...                 # navbar, footer, theme provider/toggle, language switcher
i18n/                 # locale config + typed dictionaries (bn is the source shape)
lib/site.ts           # contact email (D4) + ROBOTS registry (price: null until confirmed)
scripts/decode-images.mjs  # decodes *.webp.b64 → public/robots/ (predev/prebuild)
proxy.ts              # locale rewrite (Next.js 16 proxy convention)
public/robots/        # decoded concept renders (gitignored; real photos win)
```

## Owner decisions applied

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
| D10 | Dark mode is the default theme |

Fonts: Mina (Suman Bhandary, Natanael Gama, Mooniak; weights 400/700), Outfit and Inter — each verified as SIL OFL via the google/fonts repository; loaded and self-hosted by `next/font/google` (no external runtime requests).

Featured gradient tokens (provisional, D8) are defined in `app/globals.css`: blue-purple, violet-pink, orange-red, emerald-blue. They are used only in the featured accent; all other surfaces stay neutral black/white.

## Deployment (Vercel — P4)

The project is Vercel-ready with zero configuration (Next.js App Router):

1. Repository: `asib-hossain/OOFROBOT` (this repo, branch `main`).
2. In Vercel: **Add New → Project → Import** the repository.
3. Framework preset: Next.js (auto-detected). Build command `next build` (runs `scripts/decode-images.mjs` first). No environment variables are required.
4. Custom domain can be attached later (D6).

## Placeholders & limitations

- QUBI/ERA visuals are **temporary AI-generated concept renders** (WebP, 480×640), clearly labeled on-page; replace with real product photos by putting them in `public/robots/` (decode script never overwrites them).
- Prices are **not announced**; the showcase shows a contact-for-price state. Set `price` in `lib/site.ts` once the Owner confirms amounts. No availability or delivery dates are shown anywhere.
- Pre-order is an **email-based interest flow** — no backend, no stored data; the UI discloses this in both languages.
- `/technology` and `/about` remain W1 stubs (W3+).
- Contact email uses the Owner's public email (`asib.contact.bd@gmail.com`) until a domain email exists (D6).
- `package-lock.json` is generated locally by `npm install`; it is not tracked. Commit it from a full clone when convenient.
