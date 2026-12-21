"use client";

import type { ReactNode } from "react";

import { useEffect, useState } from "react";
import Link from "next/link";

import { BrandName, withBrand } from "@/components/brand-name";

type Locale = "bn" | "en";
type Profile = {
  id: string;
  name: string;
  board: string;
  display: string;
  audio: string;
  touch: boolean;
  imu: boolean;
  microphone: boolean;
  features: string[];
  pins: string;
  updatedAt: string;
};

const STORAGE_KEY = "kaqj-robo-hardware-profiles-v1";
const featureOptions = ["Face Engine", "Clock", "Games", "Tilt Navigation", "Touch Navigation", "Voice Engine", "Wi-Fi"];

const copy = {
  en: {
    eyebrow: "OWNER CONSOLE", title: "Control the platform.", subtitle: "Manage robot configurations and monitor the OS release pipeline from one workspace.",
    back: "View website", overview: "Overview", profiles: "Hardware profiles", os: "OS management", devices: "Devices", orders: "Orders",
    welcome: "Good to see you.", note: "Your private workspace for KAQJ ROBO operations.",
    saved: "Saved profiles", board: "Supported boards", pipeline: "Release pipeline", github: "GitHub connection",
    connectedLater: "Connection will be configured later", notConnected: "Not connected", view: "View details",
    profileTitle: "Hardware Profile Builder", profileDesc: "Create reusable configurations for each robot build.",
    newProfile: "New profile", profileName: "Profile name", boardLabel: "ESP32 board", displayLabel: "Display", audioLabel: "Audio output",
    touch: "TTP223 touch sensor", imu: "MPU6050 IMU", mic: "Microphone", features: "OS features", pins: "GPIO pin mapping / notes",
    pinsHint: "Example: OLED SDA=4, SCL=5; Touch=2; I2C shared with IMU.", save: "Save profile", cancel: "Cancel", savedList: "Saved configurations",
    noProfiles: "No profiles saved yet", noProfilesText: "Create your first hardware profile. It will be saved in this browser for this UI preview.",
    load: "Load", edit: "Edit", duplicate: "Duplicate", delete: "Delete", loaded: "Loaded into builder", local: "Local preview storage",
    builder: "Configure hardware", releaseTitle: "OS & Firmware", releaseDesc: "The source of truth stays in GitHub. This panel will read approved releases and build information later.",
    repo: "OS repository", branch: "Branch", latest: "Latest release", workflow: "Build workflow", waiting: "Integration pending",
    c3: "ESP32-C3", s3: "ESP32-S3", sh: "1.3” SH1106 · 128×64", ssd: "0.96” SSD1306 · 128×64", none: "No display selected",
    speaker: "Speaker", buzzer: "Buzzer", noAudio: "No audio hardware", saveNotice: "Profile saved in this browser preview. Database sync is not connected yet.",
    adminOnly: "Owner access only", adminText: "Authentication and server-side admin authorization will be connected in a later milestone.",
    customers: "Customers", robots: "Robots", revenue: "Orders", active: "Active profiles",
  },
  bn: {
    eyebrow: "ওনার কনসোল", title: "প্ল্যাটফর্ম পরিচালনা করুন।", subtitle: "এক জায়গা থেকে Robot Configuration তৈরি করুন এবং OS Release Pipeline দেখুন।",
    back: "ওয়েবসাইট দেখুন", overview: "ওভারভিউ", profiles: "Hardware Profiles", os: "OS Management", devices: "ডিভাইস", orders: "অর্ডার",
    welcome: "স্বাগতম।", note: "KAQJ ROBO পরিচালনার জন্য আপনার নিজস্ব Workspace।",
    saved: "সেভ করা Profile", board: "সমর্থিত Board", pipeline: "Release Pipeline", github: "GitHub সংযোগ",
    connectedLater: "পরে সংযোগ করা হবে", notConnected: "সংযুক্ত নয়", view: "বিস্তারিত",
    profileTitle: "Hardware Profile Builder", profileDesc: "প্রতিটি Robot-এর জন্য পুনরায় ব্যবহারযোগ্য Hardware Configuration তৈরি করুন।",
    newProfile: "নতুন Profile", profileName: "Profile-এর নাম", boardLabel: "ESP32 Board", displayLabel: "Display", audioLabel: "Audio Output",
    touch: "TTP223 Touch Sensor", imu: "MPU6050 IMU", mic: "Microphone", features: "OS Features", pins: "GPIO Pin Mapping / নোট",
    pinsHint: "উদাহরণ: OLED SDA=4, SCL=5; Touch=2; IMU একই I2C Bus ব্যবহার করবে।", save: "Profile Save করুন", cancel: "বাতিল", savedList: "সেভ করা Configuration",
    noProfiles: "এখনো কোনো Profile নেই", noProfilesText: "প্রথম Hardware Profile তৈরি করুন। এই Preview-এর জন্য এটি এই Browser-এ সেভ হবে।",
    load: "Load", edit: "Edit", duplicate: "Duplicate", delete: "Delete", loaded: "Builder-এ Load হয়েছে", local: "Local Preview Storage",
    builder: "Hardware Configure করুন", releaseTitle: "OS ও Firmware", releaseDesc: "OS-এর মূল Source Code GitHub-এ থাকবে। পরে এই Panel অনুমোদিত Release ও Build Information দেখাবে।",
    repo: "OS Repository", branch: "Branch", latest: "সর্বশেষ Release", workflow: "Build Workflow", waiting: "Integration বাকি",
    c3: "ESP32-C3", s3: "ESP32-S3", sh: "1.3” SH1106 · 128×64", ssd: "0.96” SSD1306 · 128×64", none: "কোনো Display নির্বাচন করা হয়নি",
    speaker: "Speaker", buzzer: "Buzzer", noAudio: "Audio Hardware নেই", saveNotice: "এই Browser Preview-তে Profile সেভ হয়েছে। Database Sync এখনো যুক্ত হয়নি।",
    adminOnly: "শুধু Owner-এর জন্য", adminText: "Authentication ও Server-side Admin Authorization পরবর্তী ধাপে যুক্ত হবে।",
    customers: "কাস্টমার", robots: "রোবট", revenue: "অর্ডার", active: "Active Profile",
  },
};

const emptyProfile = (): Omit<Profile, "id" | "updatedAt"> => ({
  name: "", board: "ESP32-C3", display: "1.3-inch SH1106", audio: "Speaker",
  touch: true, imu: false, microphone: false,
  features: ["Face Engine", "Clock", "Touch Navigation"], pins: "OLED SDA=4, SCL=5\nTouch=2",
});

function Icon({ name }: { name: "grid" | "cpu" | "layers" | "github" | "box" | "users" | "orders" | "plus" | "save" | "copy" | "edit" | "trash" | "arrow" | "check" | "radio" }) {
  const paths: Record<string, ReactNode> = {
    grid: <><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></>,
    cpu: <><rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 1v5m6-5v5M9 18v5m6-5v5M1 9h5m-5 6h5m12-6h5m-5 6h5"/></>,
    layers: <><path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5"/></>,
    github: <><path d="M9 19c-4.3 1.4-4.3-2.5-6-3m12 6v-3.9a3.4 3.4 0 0 0-.9-2.7c3-.3 6.1-1.5 6.1-6.7a5.2 5.2 0 0 0-1.4-3.6 4.8 4.8 0 0 0-.1-3.6S17.5 1.2 15 3a13.4 13.4 0 0 0-7 0C5.5 1.2 4.3 1.5 4.3 1.5a4.8 4.8 0 0 0-.1 3.6 5.2 5.2 0 0 0-1.4 3.6c0 5.2 3.1 6.4 6.1 6.7A3.4 3.4 0 0 0 8 18v4"/></>,
    box: <><path d="m12 3 9 5v8l-9 5-9-5V8l9-5Z"/><path d="m3 8 9 5 9-5m-9 5v8"/></>,
    users: <><circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0m1-15a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5"/></>,
    orders: <><path d="M4 4h16v16H4zM8 8h8M8 12h8M8 16h5"/></>,
    plus: <><path d="M12 5v14M5 12h14"/></>,
    save: <><path d="M5 3h12l4 4v14H3V3h2Z"/><path d="M7 3v6h10V3m-9 18v-7h8v7"/></>,
    copy: <><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></>,
    edit: <><path d="m15 5 4 4M4 20l4-.8L19 8a2.8 2.8 0 0 0-4-4L4 15l-0 5Z"/></>,
    trash: <><path d="M3 6h18m-2 0-1 14H6L5 6m3 0V3h8v3m-7 4v6m4-6v6"/></>,
    arrow: <><path d="M5 12h14m-6-6 6 6-6 6"/></>,
    check: <><path d="m5 12 4 4L19 6"/></>,
    radio: <><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/></>,
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="size-4">{paths[name]}</svg>;
}

export function AdminWorkspace({ locale }: { locale: Locale }) {
  const t = copy[locale];
  const [active, setActive] = useState("overview");
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [form, setForm] = useState(emptyProfile());
  const [editing, setEditing] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (stored) setProfiles(JSON.parse(stored) as Profile[]);
    } catch { /* Ignore invalid local preview data. */ }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (hydrated) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(profiles));
  }, [profiles, hydrated]);

  function update<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function toggleFeature(feature: string) {
    setForm((current) => ({
      ...current,
      features: current.features.includes(feature)
        ? current.features.filter((item) => item !== feature)
        : [...current.features, feature],
    }));
  }

  function saveProfile() {
    const name = form.name.trim();
    if (!name) { setNotice(locale === "bn" ? "Profile-এর নাম লিখুন।" : "Enter a profile name first."); return; }
    const now = new Date().toISOString();
    if (editing) {
      setProfiles((items) => items.map((item) => item.id === editing ? { ...form, name, id: editing, updatedAt: now } : item));
    } else {
      setProfiles((items) => [{ ...form, name, id: crypto.randomUUID(), updatedAt: now }, ...items]);
    }
    setEditing(null);
    setForm(emptyProfile());
    setNotice(t.saveNotice);
  }

  function loadProfile(profile: Profile) {
    setForm({ name: profile.name, board: profile.board, display: profile.display, audio: profile.audio, touch: profile.touch, imu: profile.imu, microphone: profile.microphone, features: [...profile.features], pins: profile.pins });
    setEditing(profile.id);
    setActive("profiles");
    setNotice(t.loaded);
  }

  function duplicateProfile(profile: Profile) {
    setProfiles((items) => [{ ...profile, id: crypto.randomUUID(), name: `${profile.name} Copy`, updatedAt: new Date().toISOString() }, ...items]);
    setNotice(t.saveNotice);
  }

  const nav = [
    { id: "overview", label: t.overview, icon: "grid" as const },
    { id: "profiles", label: t.profiles, icon: "layers" as const },
    { id: "os", label: t.os, icon: "github" as const },
    { id: "devices", label: t.devices, icon: "box" as const },
    { id: "orders", label: t.orders, icon: "orders" as const },
  ];

  return (
    <main className="min-h-[calc(100vh-4rem)] bg-neutral-50 px-4 py-7 text-neutral-950 dark:bg-neutral-950 dark:text-white sm:px-6 lg:px-8">
      <div className="mx-auto max-w-[1440px]">
        <div className="mb-7 flex flex-wrap items-center justify-between gap-4">
          <div><p className="mb-2 text-[10px] font-semibold tracking-[.25em] text-neutral-500">{t.eyebrow}</p><h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">{t.title}</h1><p className="mt-2 max-w-2xl text-sm text-neutral-500 dark:text-neutral-400">{t.subtitle}</p></div>
          <Link href={`/${locale}`} className="rounded-full border border-neutral-200 px-4 py-2.5 text-sm hover:bg-neutral-100 dark:border-neutral-800 dark:hover:bg-neutral-900">{t.back}</Link>
        </div>

        <div className="grid gap-5 lg:grid-cols-[245px_1fr]">
          <aside className="h-fit rounded-3xl border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-900/60">
            <div className="flex items-center gap-3 px-3 py-4"><div className="grid size-10 place-items-center rounded-2xl bg-neutral-950 text-white dark:bg-white dark:text-neutral-950"><Icon name="cpu"/></div><div><p className="text-sm font-semibold"><BrandName /></p><p className="text-xs text-neutral-500">{t.adminOnly}</p></div></div>
            <div className="my-2 h-px bg-neutral-100 dark:bg-neutral-800"/>
            <nav className="grid gap-1">{nav.map((item) => <button key={item.id} onClick={() => setActive(item.id)} className={`flex items-center gap-3 rounded-xl px-3 py-3 text-left text-sm transition ${active === item.id ? "bg-neutral-950 text-white dark:bg-white dark:text-neutral-950" : "text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:hover:bg-neutral-800 dark:hover:text-white"}`}><Icon name={item.icon}/>{item.label}</button>)}</nav>
            <div className="mt-6 rounded-2xl bg-neutral-50 p-4 dark:bg-neutral-800/60"><p className="text-xs font-semibold">{t.adminOnly}</p><p className="mt-1 text-xs leading-5 text-neutral-500">{t.adminText}</p></div>
          </aside>

          <section className="min-w-0 space-y-5">
            {active === "overview" && <>
              <div className="rounded-3xl bg-neutral-950 p-6 text-white sm:p-8"><p className="text-xs tracking-[.2em] text-neutral-400">{t.welcome.toUpperCase()}</p><div className="mt-3 flex flex-wrap items-end justify-between gap-4"><div><h2 className="font-display text-3xl font-semibold sm:text-4xl">{withBrand("KAQJ ROBO OS Center")}</h2><p className="mt-2 text-sm text-neutral-400">{withBrand(t.note)}</p></div><button onClick={() => setActive("profiles")} className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-3 text-sm font-semibold text-neutral-950"><Icon name="plus"/>{t.newProfile}</button></div></div>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[{label:t.saved,value:String(profiles.length),icon:"layers" as const},{label:t.board,value:"2",icon:"cpu" as const},{label:t.pipeline,value:t.waiting,icon:"radio" as const},{label:t.github,value:t.notConnected,icon:"github" as const}].map((item)=><div key={item.label} className="rounded-2xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900/60"><div className="mb-4 flex items-center justify-between text-neutral-500"><span className="text-xs">{item.label}</span><Icon name={item.icon}/></div><p className="text-xl font-semibold">{item.value}</p></div>)}</div>
              <div className="grid gap-4 xl:grid-cols-2"><button onClick={() => setActive("profiles")} className="rounded-3xl border border-neutral-200 bg-white p-6 text-left transition hover:border-neutral-400 dark:border-neutral-800 dark:bg-neutral-900/60 dark:hover:border-neutral-600"><div className="mb-5 grid size-11 place-items-center rounded-2xl bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"><Icon name="layers"/></div><h3 className="text-lg font-semibold">{t.profileTitle}</h3><p className="mt-2 text-sm text-neutral-500">{t.profileDesc}</p><span className="mt-5 inline-flex items-center gap-2 text-sm font-medium">{t.view}<Icon name="arrow"/></span></button><button onClick={() => setActive("os")} className="rounded-3xl border border-neutral-200 bg-white p-6 text-left transition hover:border-neutral-400 dark:border-neutral-800 dark:bg-neutral-900/60 dark:hover:border-neutral-600"><div className="mb-5 grid size-11 place-items-center rounded-2xl bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"><Icon name="github"/></div><h3 className="text-lg font-semibold">{t.releaseTitle}</h3><p className="mt-2 text-sm text-neutral-500">{t.releaseDesc}</p><span className="mt-5 inline-flex items-center gap-2 text-sm font-medium">{t.view}<Icon name="arrow"/></span></button></div>
            </>}

            {active === "profiles" && <>
              <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs tracking-[.2em] text-neutral-500">{t.builder.toUpperCase()}</p><h2 className="mt-2 text-2xl font-semibold">{t.profileTitle}</h2><p className="mt-2 text-sm text-neutral-500">{t.profileDesc}</p></div><span className="rounded-full border border-neutral-200 px-3 py-1.5 text-xs text-neutral-500 dark:border-neutral-800">{t.local}</span></div>
              <div className="grid gap-5 xl:grid-cols-[1.15fr_.85fr]">
                <div className="rounded-3xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900/60 sm:p-7">
                  <div className="mb-6 flex items-center justify-between"><h3 className="font-semibold">{t.builder}</h3><span className="text-xs text-neutral-500">{editing ? t.edit : t.newProfile}</span></div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="sm:col-span-2"><span className="mb-2 block text-xs text-neutral-500">{t.profileName}</span><input value={form.name} onChange={(e) => update("name", e.target.value)} placeholder="e.g. QUBI Basic" className="w-full rounded-xl border border-neutral-200 bg-transparent px-4 py-3 text-sm outline-none focus:border-neutral-500 dark:border-neutral-700"/></label>
                    <label><span className="mb-2 block text-xs text-neutral-500">{t.boardLabel}</span><select value={form.board} onChange={(e) => update("board", e.target.value)} className="w-full rounded-xl border border-neutral-200 bg-transparent px-3 py-3 text-sm dark:border-neutral-700"><option>ESP32-C3</option><option>ESP32-S3</option></select></label>
                    <label><span className="mb-2 block text-xs text-neutral-500">{t.displayLabel}</span><select value={form.display} onChange={(e) => update("display", e.target.value)} className="w-full rounded-xl border border-neutral-200 bg-transparent px-3 py-3 text-sm dark:border-neutral-700"><option>1.3-inch SH1106</option><option>0.96-inch SSD1306</option><option>1.3-inch SSD1306</option><option>None</option></select></label>
                    <label className="sm:col-span-2"><span className="mb-2 block text-xs text-neutral-500">{t.audioLabel}</span><select value={form.audio} onChange={(e) => update("audio", e.target.value)} className="w-full rounded-xl border border-neutral-200 bg-transparent px-3 py-3 text-sm dark:border-neutral-700"><option>Speaker</option><option>Buzzer</option><option>None</option></select></label>
                  </div>
                  <div className="my-6 h-px bg-neutral-100 dark:bg-neutral-800"/>
                  <div className="grid gap-3 sm:grid-cols-3">{[{key:"touch" as const,label:t.touch},{key:"imu" as const,label:t.imu},{key:"microphone" as const,label:t.mic}].map((item)=><label key={item.key} className="flex items-center gap-3 rounded-xl border border-neutral-200 p-3 text-sm dark:border-neutral-800"><input type="checkbox" checked={form[item.key]} onChange={(e) => update(item.key,e.target.checked)} className="size-4 accent-neutral-900 dark:accent-white"/>{item.label}</label>)}</div>
                  <div className="my-6 h-px bg-neutral-100 dark:bg-neutral-800"/>
                  <p className="mb-3 text-xs text-neutral-500">{t.features}</p><div className="grid gap-2 sm:grid-cols-2">{featureOptions.map((feature)=><label key={feature} className="flex items-center gap-3 rounded-xl bg-neutral-50 px-3 py-2.5 text-sm dark:bg-neutral-950"><input type="checkbox" checked={form.features.includes(feature)} onChange={() => toggleFeature(feature)} className="size-4 accent-neutral-900 dark:accent-white"/>{feature}</label>)}</div>
                  <label className="mt-6 block"><span className="mb-2 block text-xs text-neutral-500">{t.pins}</span><textarea value={form.pins} onChange={(e) => update("pins", e.target.value)} rows={4} placeholder={t.pinsHint} className="w-full resize-y rounded-xl border border-neutral-200 bg-transparent px-4 py-3 font-mono text-xs outline-none focus:border-neutral-500 dark:border-neutral-700"/></label>
                  {notice && <p role="status" className="mt-4 rounded-xl bg-neutral-100 px-4 py-3 text-xs text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">{notice}</p>}
                  <div className="mt-5 flex flex-wrap gap-2"><button onClick={saveProfile} className="inline-flex items-center gap-2 rounded-full bg-neutral-950 px-5 py-3 text-sm font-semibold text-white hover:bg-neutral-800 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"><Icon name="save"/>{t.save}</button><button onClick={() => {setForm(emptyProfile());setEditing(null);setNotice("");}} className="rounded-full border border-neutral-200 px-5 py-3 text-sm dark:border-neutral-700">{t.cancel}</button></div>
                </div>
                <div className="rounded-3xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900/60 sm:p-6">
                  <div className="mb-5 flex items-center justify-between"><h3 className="font-semibold">{t.savedList}</h3><span className="rounded-full bg-neutral-100 px-2.5 py-1 text-xs text-neutral-500 dark:bg-neutral-800">{profiles.length}</span></div>
                  {profiles.length === 0 ? <div className="grid min-h-56 place-items-center rounded-2xl border border-dashed border-neutral-200 px-5 text-center dark:border-neutral-800"><div><div className="mx-auto mb-3 grid size-11 place-items-center rounded-2xl bg-neutral-100 text-neutral-500 dark:bg-neutral-800"><Icon name="layers"/></div><p className="text-sm font-medium">{t.noProfiles}</p><p className="mt-2 text-xs leading-5 text-neutral-500">{t.noProfilesText}</p></div></div> : <div className="space-y-3">{profiles.map((profile)=><div key={profile.id} className="rounded-2xl border border-neutral-200 p-4 dark:border-neutral-800"><div className="flex items-start justify-between gap-3"><div><p className="font-semibold">{profile.name}</p><p className="mt-1 text-xs text-neutral-500">{profile.board} · {profile.display}</p><p className="mt-1 text-xs text-neutral-500">{profile.audio} · {[profile.touch && "Touch",profile.imu && "IMU",profile.microphone && "Mic"].filter(Boolean).join(" / ") || "No optional sensors"}</p></div><span className="rounded-full bg-neutral-100 px-2 py-1 text-[10px] text-neutral-500 dark:bg-neutral-800">{t.local}</span></div><div className="mt-4 flex flex-wrap gap-2"><button onClick={() => loadProfile(profile)} className="rounded-full bg-neutral-950 px-3 py-2 text-xs font-medium text-white dark:bg-white dark:text-neutral-950">{t.load}</button><button onClick={() => duplicateProfile(profile)} aria-label={t.duplicate} className="rounded-full border border-neutral-200 p-2 dark:border-neutral-700"><Icon name="copy"/></button><button onClick={() => loadProfile(profile)} aria-label={t.edit} className="rounded-full border border-neutral-200 p-2 dark:border-neutral-700"><Icon name="edit"/></button><button onClick={() => {if(window.confirm(t.delete+"?")) setProfiles((items)=>items.filter((item)=>item.id!==profile.id));}} aria-label={t.delete} className="rounded-full border border-neutral-200 p-2 text-red-500 dark:border-neutral-700"><Icon name="trash"/></button></div></div>)}</div>}
                </div>
              </div>
            </>}

            {active === "os" && <div className="space-y-5"><div><p className="text-xs tracking-[.2em] text-neutral-500">GITHUB · RELEASES · BUILDS</p><h2 className="mt-2 text-2xl font-semibold">{t.releaseTitle}</h2><p className="mt-2 max-w-2xl text-sm text-neutral-500">{t.releaseDesc}</p></div><div className="rounded-3xl border border-neutral-200 bg-white p-6 dark:border-neutral-800 dark:bg-neutral-900/60"><div className="flex items-center gap-3"><div className="grid size-11 place-items-center rounded-2xl bg-neutral-100 dark:bg-neutral-800"><Icon name="github"/></div><div><p className="font-semibold">asib-hossain / KAQJ-ROBO-MINI-OS</p><p className="text-xs text-neutral-500">{t.repo}</p></div><span className="ml-auto rounded-full border border-neutral-200 px-3 py-1 text-xs text-neutral-500 dark:border-neutral-700">{t.notConnected}</span></div><div className="mt-6 grid gap-3 sm:grid-cols-3">{[t.branch,t.latest,t.workflow].map((label)=><div key={label} className="rounded-2xl bg-neutral-50 p-4 dark:bg-neutral-950"><p className="text-xs text-neutral-500">{label}</p><p className="mt-2 text-sm font-medium">{t.waiting}</p></div>)}</div></div><p className="rounded-2xl bg-neutral-100 p-4 text-xs leading-5 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">{t.waiting}: GitHub API, repository permissions, CI workflow and release manifest are not connected in this UI-only milestone.</p></div>}

            {(active === "devices" || active === "orders") && <div className="rounded-3xl border border-neutral-200 bg-white p-8 dark:border-neutral-800 dark:bg-neutral-900/60"><div className="mb-4 grid size-12 place-items-center rounded-2xl bg-neutral-100 text-neutral-500 dark:bg-neutral-800"><Icon name={active === "devices" ? "box" : "orders"}/></div><h2 className="text-2xl font-semibold">{active === "devices" ? t.devices : t.orders}</h2><p className="mt-2 text-sm text-neutral-500">{t.waiting}. Backend integration is planned for a later milestone.</p></div>}
          </section>
        </div>
      </div>
    </main>
  );
}
