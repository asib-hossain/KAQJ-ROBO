"use client";

import type { ReactNode } from "react";

import Link from "next/link";
import { useState } from "react";

import { withBrand } from "@/components/brand-name";

type Locale = "bn" | "en";

const copy = {
  en: {
    eyebrow: "CUSTOMER SPACE",
    title: "Your robots,",
    titleAccent: "one place.",
    subtitle: "Connect your OOFROBOT robot to unlock its controls and device settings.",
    robots: "My robots",
    add: "Connect a robot",
    empty: "No robot connected yet",
    emptyText: "Once you pair an OOFROBOT robot with your account, it will appear here.",
    connect: "Start pairing",
    overview: "Overview",
    controls: "Robot controls",
    settings: "Device settings",
    firmware: "Firmware",
    status: "Not connected",
    statusText: "Pair a robot to see its live status.",
    quick: "Quick actions",
    face: "Face & emotion",
    sleep: "Sleep / wake",
    brightness: "Display brightness",
    unavailable: "Available after a robot is connected",
    account: "Account",
    back: "Back to OOFROBOT",
    preview: "Dashboard preview",
  },
  bn: {
    eyebrow: "কাস্টমার স্পেস",
    title: "আপনার রোবট,",
    titleAccent: "এক জায়গায়।",
    subtitle: "কন্ট্রোল ও সেটিংস ব্যবহার করতে আপনার OOFROBOT রোবটটি অ্যাকাউন্টে যুক্ত করুন।",
    robots: "আমার রোবট",
    add: "রোবট যুক্ত করুন",
    empty: "এখনো কোনো রোবট যুক্ত হয়নি",
    emptyText: "OOFROBOT রোবট Pair করলে সেটি এখানে দেখা যাবে।",
    connect: "Pairing শুরু করুন",
    overview: "ওভারভিউ",
    controls: "রোবট কন্ট্রোল",
    settings: "ডিভাইস সেটিংস",
    firmware: "ফার্মওয়্যার",
    status: "সংযুক্ত নয়",
    statusText: "লাইভ Status দেখতে একটি রোবট Pair করুন।",
    quick: "দ্রুত অ্যাকশন",
    face: "Face ও Emotion",
    sleep: "Sleep / Wake",
    brightness: "Display Brightness",
    unavailable: "রোবট যুক্ত হলে ব্যবহার করা যাবে",
    account: "অ্যাকাউন্ট",
    back: "OOFROBOT-তে ফিরুন",
    preview: "ড্যাশবোর্ড প্রিভিউ",
  },
};

function Icon({ name }: { name: "bot" | "grid" | "sliders" | "cpu" | "plus" | "arrow" | "user" | "wifi" | "spark" }) {
  const paths: Record<string, ReactNode> = {
    bot: <><rect x="4" y="7" width="16" height="13" rx="4"/><path d="M12 3v4M8 12h.01M16 12h.01M9 16h6"/></>,
    grid: <><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></>,
    sliders: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></>,
    cpu: <><rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 1v5m6-5v5M9 18v5m6-5v5M1 9h5m-5 6h5m12-6h5m-5 6h5"/></>,
    plus: <><path d="M12 5v14M5 12h14"/></>,
    arrow: <><path d="M5 12h14m-6-6 6 6-6 6"/></>,
    user: <><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></>,
    wifi: <><path d="M5 9a11 11 0 0 1 14 0M8 12a6.5 6.5 0 0 1 8 0m-5 4h.01"/></>,
    spark: <><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"/><path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z"/></>,
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="size-5">{paths[name]}</svg>;
}

export function CustomerDashboard({ locale }: { locale: Locale }) {
  const t = copy[locale];
  const [active, setActive] = useState("overview");
  const nav = [
    { id: "overview", label: t.overview, icon: "grid" as const },
    { id: "controls", label: t.controls, icon: "sliders" as const },
    { id: "settings", label: t.settings, icon: "cpu" as const },
    { id: "firmware", label: t.firmware, icon: "spark" as const },
  ];

  return (
    <main className="min-h-[calc(100vh-4rem)] bg-neutral-50 px-4 py-8 text-neutral-950 dark:bg-neutral-950 dark:text-white sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="mb-2 text-[11px] font-semibold tracking-[.24em] text-neutral-500">{t.eyebrow}</p>
            <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-5xl">{t.title} <span className="text-neutral-400">{t.titleAccent}</span></h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-neutral-500 dark:text-neutral-400">{t.subtitle}</p>
          </div>
          <Link href={`/${locale}`} className="rounded-full border border-neutral-200 px-4 py-2.5 text-sm transition hover:bg-neutral-100 dark:border-neutral-800 dark:hover:bg-neutral-900">{withBrand(t.back)}</Link>
        </div>

        <div className="grid gap-5 lg:grid-cols-[230px_1fr]">
          <aside className="rounded-3xl border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-900/60">
            <div className="flex items-center gap-3 rounded-2xl px-3 py-4">
              <div className="grid size-10 place-items-center rounded-full bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300"><Icon name="user"/></div>
              <div><p className="text-sm font-semibold">{t.account}</p><p className="text-xs text-neutral-500">Preview account</p></div>
            </div>
            <div className="my-2 h-px bg-neutral-100 dark:bg-neutral-800"/>
            <nav className="grid gap-1">
              {nav.map((item) => <button key={item.id} onClick={() => setActive(item.id)} className={`flex items-center gap-3 rounded-xl px-3 py-3 text-left text-sm transition ${active === item.id ? "bg-neutral-950 text-white dark:bg-white dark:text-neutral-950" : "text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:hover:bg-neutral-800 dark:hover:text-white"}`}><Icon name={item.icon}/>{item.label}</button>)}
            </nav>
            <div className="mt-6 rounded-2xl bg-neutral-50 p-4 dark:bg-neutral-800/60">
              <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-neutral-500"><Icon name="spark"/> {t.preview}</div>
              <p className="text-xs leading-5 text-neutral-500">{t.unavailable}.</p>
            </div>
          </aside>

          <section className="min-w-0 space-y-5">
            <div className="grid gap-5 xl:grid-cols-[1.35fr_.65fr]">
              <div className="relative overflow-hidden rounded-3xl bg-neutral-950 p-6 text-white sm:p-8">
                <div className="absolute -right-16 -top-24 size-72 rounded-full bg-blue-500/20 blur-3xl"/>
                <div className="relative flex min-h-52 flex-col justify-between">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium tracking-[.2em] text-neutral-400">{t.robots.toUpperCase()}</span>
                    <span className="rounded-full border border-white/15 px-3 py-1 text-xs text-neutral-300">{t.status}</span>
                  </div>
                  <div className="flex flex-wrap items-end justify-between gap-5">
                    <div><h2 className="font-display text-3xl font-semibold sm:text-4xl">Your next companion.</h2><p className="mt-2 max-w-sm text-sm text-neutral-400">{t.emptyText}</p></div>
                    <div className="grid size-24 place-items-center rounded-[2rem] border border-white/10 bg-white/5 text-neutral-300"><Icon name="bot"/></div>
                  </div>
                </div>
              </div>
              <div className="rounded-3xl border border-neutral-200 bg-white p-6 dark:border-neutral-800 dark:bg-neutral-900/60">
                <div className="mb-5 flex items-center justify-between"><span className="text-sm font-semibold">{t.status}</span><span className="size-2 rounded-full bg-neutral-400"/></div>
                <div className="mb-3 grid size-12 place-items-center rounded-2xl bg-neutral-100 text-neutral-500 dark:bg-neutral-800"><Icon name="wifi"/></div>
                <p className="text-sm text-neutral-500 dark:text-neutral-400">{t.statusText}</p>
                <button type="button" disabled className="mt-6 inline-flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-full bg-neutral-100 px-4 py-3 text-sm font-medium text-neutral-400 dark:bg-neutral-800">{t.connect}<Icon name="arrow"/></button>
              </div>
            </div>

            <div className="rounded-3xl border border-neutral-200 bg-white p-6 dark:border-neutral-800 dark:bg-neutral-900/60 sm:p-8">
              <div className="mb-6 flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs tracking-[.18em] text-neutral-500">{t.robots.toUpperCase()}</p><h2 className="mt-2 text-xl font-semibold">{t.empty}</h2></div><button type="button" disabled className="inline-flex cursor-not-allowed items-center gap-2 rounded-full border border-neutral-200 px-4 py-2.5 text-sm text-neutral-400 dark:border-neutral-700"><Icon name="plus"/>{t.add}</button></div>
              <div className="grid min-h-40 place-items-center rounded-2xl border border-dashed border-neutral-200 bg-neutral-50/70 px-6 py-8 text-center dark:border-neutral-800 dark:bg-neutral-950/40">
                <div className="mb-3 grid size-12 place-items-center rounded-2xl bg-white text-neutral-500 shadow-sm dark:bg-neutral-900"><Icon name="bot"/></div>
                <p className="font-medium">{t.empty}</p><p className="mt-1 max-w-sm text-sm text-neutral-500">{t.emptyText}</p>
              </div>
            </div>

            <div className="grid gap-5 md:grid-cols-3">
              {[t.face, t.sleep, t.brightness].map((label, index) => <div key={label} className="rounded-2xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900/60"><div className="mb-4 grid size-10 place-items-center rounded-xl bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300"><Icon name={index === 0 ? "spark" : index === 1 ? "bot" : "sliders"}/></div><p className="font-medium">{label}</p><p className="mt-1 text-xs text-neutral-500">{t.unavailable}</p></div>)}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
