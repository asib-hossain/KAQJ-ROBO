"use client";

import type { ReactNode } from "react";

import { useEffect, useState } from "react";
import Link from "next/link";

import { BrandName, withBrand } from "@/components/brand-name";
import { AdminAuditTrail, AdminManagement } from "@/components/portal/admin-management";
import {
  ProfileApiError,
  createProfile,
  deleteProfile,
  duplicateProfile,
  hasNameVersionConflict,
  listProfiles,
  parseProfileConfig,
  toCreatePayload,
  toFormValues,
  toUpdatePayload,
  updateProfile,
  type HardwareProfileConfig,
  type HardwareProfileRecord,
  type ProfileFormValues,
} from "@/lib/api/admin-profiles";

type Locale = "bn" | "en";

/**
 * Admin Phase 1 — the profile builder persists through the Owner-protected
 * hardware-profiles API (database is the single source of truth). The old
 * localStorage mechanism (`kaqj-robo-hardware-profiles-v1`) is no longer
 * read or written for persistence; the key is only scanned once to OFFER an
 * explicit, Owner-confirmed import of legacy browser profiles. Nothing is
 * ever deleted automatically.
 */

const LEGACY_STORAGE_KEY = "kaqj-robo-hardware-profiles-v1";
const LEGACY_DISMISS_KEY = "kaqj-robo-hw-legacy-import-dismissed-v1";

type LegacyProfile = { name: string; config: HardwareProfileConfig };
type LegacyScan = { items: LegacyProfile[]; invalid: number };
type Notice = { kind: "info" | "success" | "error"; text: string };

const en = {
  eyebrow: "OWNER CONSOLE", title: "Control the platform.", subtitle: "Manage robot configurations and monitor the OS release pipeline from one workspace.",
  back: "View website", overview: "Overview", profiles: "Hardware profiles", os: "OS management", devices: "Devices", orders: "Orders",
  admins: "Admin management", auditLog: "Audit log",
  welcome: "Good to see you.", note: "Your private workspace for KAQJ ROBO operations.",
  saved: "Saved profiles", board: "Supported boards", pipeline: "Release pipeline", github: "GitHub connection",
  connectedLater: "Connection will be configured later", notConnected: "Not connected", view: "View details",
  profileTitle: "Hardware Profile Builder", profileDesc: "Create reusable configurations for each robot build.",
  newProfile: "New profile", profileName: "Profile name", boardLabel: "ESP32 board", displayLabel: "Display", audioLabel: "Audio output",
  touch: "TTP223 touch sensor", imu: "MPU6050 IMU", mic: "Microphone", features: "OS features", pins: "GPIO pin mapping / notes",
  pinsHint: "Example: OLED SDA=4, SCL=5; Touch=2; I2C shared with IMU.", save: "Save profile", cancel: "Cancel", savedList: "Saved configurations",
  noProfiles: "No profiles saved yet", noProfilesText: "Create your first hardware profile. Profiles are stored securely in the database.",
  load: "Load", edit: "Edit", duplicate: "Duplicate", delete: "Delete", loaded: "Loaded into builder", storage: "Database",
  builder: "Configure hardware", releaseTitle: "OS & Firmware", releaseDesc: "The source of truth stays in GitHub. This panel will read approved releases and build information later.",
  repo: "OS repository", branch: "Branch", latest: "Latest release", workflow: "Build workflow", waiting: "Integration pending",
  c3: "ESP32-C3", s3: "ESP32-S3", sh: "1.3” SH1106 · 128×64", ssd: "0.96” SSD1306 · 128×64", none: "No display selected",
  speaker: "Speaker", buzzer: "Buzzer", noAudio: "No audio hardware",
  adminOnly: "Owner access only", adminText: "Authentication and server-side admin authorization will be connected in a later milestone.",
  customers: "Customers", robots: "Robots", revenue: "Orders", active: "Active profiles",
  /* Phase 1 — API-backed persistence copy. */
  loadingProfiles: "Loading saved profiles…", loadFailed: "Could not load saved profiles.", retry: "Try again",
  saving: "Saving…", savingNewVersion: "Saving version…", saveAsNewVersion: "Save as new version",
  nameRequired: "Enter a profile name first.",
  savedDb: "Profile saved to the database.",
  savedAsNew: (version: number) => `Saved as version ${version}. The previous version is kept.`,
  conflict: "A profile with this name and version already exists. Change the name or use Save as new version.",
  authError: "Your Owner session has expired. Sign in again as the Owner.",
  forbiddenError: "This action needs Owner permission.",
  suspendedError: "This account is suspended.",
  networkError: "Network problem — the operation was not completed. Check your connection and try again.",
  serverError: "Server problem — please try again.",
  validationError: "The server rejected the profile data",
  deleteSuccess: "Profile deleted.",
  notFoundRefresh: "That profile no longer exists — the list was refreshed.",
  deleteConfirm: (name: string, version: number) => `Delete "${name}" (version ${version}) from the database? This cannot be undone.`,
  duplicatedAs: (name: string) => `Created copy "${name}".`,
  templateBadge: "Template", templateToggle: "Mark as reusable template",
  legacyTitle: "Old browser data found",
  legacyBanner: (count: number) => `${count} profile${count === 1 ? "" : "s"} from the old preview storage can be imported into the database. Nothing is deleted automatically.`,
  legacyInvalid: (count: number) => `${count} unreadable entr${count === 1 ? "y was" : "ies were"} skipped.`,
  legacyImport: "Import into database", legacyNotNow: "Not now", importing: "Importing…",
  legacySummary: (imported: number, skipped: number, failed: number) => `Import finished: ${imported} imported, ${skipped} skipped (name and version already exist), ${failed} failed. The old browser copy was kept.`,
};

type Copy = typeof en;

const bn: Copy = {
  eyebrow: "ওনার কনসোল", title: "প্ল্যাটফর্ম পরিচালনা করুন।", subtitle: "এক জায়গা থেকে Robot Configuration তৈরি করুন এবং OS Release Pipeline দেখুন।",
  back: "ওয়েবসাইট দেখুন", overview: "ওভারভিউ", profiles: "Hardware Profiles", os: "OS Management", devices: "ডিভাইস", orders: "অর্ডার",
  admins: "অ্যাডমিন ম্যানেজমেন্ট", auditLog: "অডিট লগ",
  welcome: "স্বাগতম।", note: "KAQJ ROBO পরিচালনার জন্য আপনার নিজস্ব Workspace।",
  saved: "সেভ করা Profile", board: "সমর্থিত Board", pipeline: "Release Pipeline", github: "GitHub সংযোগ",
  connectedLater: "পরে সংযোগ করা হবে", notConnected: "সংযুক্ত নয়", view: "বিস্তারিত",
  profileTitle: "Hardware Profile Builder", profileDesc: "প্রতিটি Robot-এর জন্য পুনরায় ব্যবহারযোগ্য Hardware Configuration তৈরি করুন।",
  newProfile: "নতুন Profile", profileName: "Profile-এর নাম", boardLabel: "ESP32 Board", displayLabel: "Display", audioLabel: "Audio Output",
  touch: "TTP223 Touch Sensor", imu: "MPU6050 IMU", mic: "Microphone", features: "OS Features", pins: "GPIO Pin Mapping / নোট",
  pinsHint: "উদাহরণ: OLED SDA=4, SCL=5; Touch=2; IMU একই I2C Bus ব্যবহার করবে।", save: "Profile Save করুন", cancel: "বাতিল", savedList: "সেভ করা Configuration",
  noProfiles: "এখনো কোনো Profile নেই", noProfilesText: "প্রথম Hardware Profile তৈরি করুন। Profile গুলো নিরাপদে ডাটাবেজে সংরক্ষণ হবে।",
  load: "Load", edit: "Edit", duplicate: "Duplicate", delete: "Delete", loaded: "Builder-এ Load হয়েছে", storage: "ডাটাবেজ",
  builder: "Hardware Configure করুন", releaseTitle: "OS ও Firmware", releaseDesc: "OS-এর মূল Source Code GitHub-এ থাকবে। পরে এই Panel অনুমোদিত Release ও Build Information দেখাবে।",
  repo: "OS Repository", branch: "Branch", latest: "সর্বশেষ Release", workflow: "Build Workflow", waiting: "Integration বাকি",
  c3: "ESP32-C3", s3: "ESP32-S3", sh: "1.3” SH1106 · 128×64", ssd: "0.96” SSD1306 · 128×64", none: "কোনো Display নির্বাচন করা হয়নি",
  speaker: "Speaker", buzzer: "Buzzer", noAudio: "Audio Hardware নেই",
  adminOnly: "শুধু Owner-এর জন্য", adminText: "Authentication ও Server-side Admin Authorization পরবর্তী ধাপে যুক্ত হবে।",
  customers: "কাস্টমার", robots: "রোবট", revenue: "অর্ডার", active: "Active Profile",
  /* Phase 1 — API-backed persistence copy. */
  loadingProfiles: "সেভ করা Profile লোড হচ্ছে…", loadFailed: "সেভ করা Profile লোড করা যায়নি।", retry: "আবার চেষ্টা করুন",
  saving: "সেভ হচ্ছে…", savingNewVersion: "Version সেভ হচ্ছে…", saveAsNewVersion: "নতুন Version হিসেবে Save",
  nameRequired: "আগে Profile-এর নাম লিখুন।",
  savedDb: "ডাটাবেজে Profile সেভ হয়েছে।",
  savedAsNew: (version: number) => `Version ${version} হিসেবে সেভ হয়েছে। আগের Version রাখা হয়েছে।`,
  conflict: "এই নাম ও Version-এ Profile আগেই আছে। নাম পরিবর্তন করুন অথবা Save as new version ব্যবহার করুন।",
  authError: "Owner Session শেষ হয়ে গেছে। আবার Owner হিসেবে Sign in করুন।",
  forbiddenError: "এই কাজে Owner অনুমতি প্রয়োজন।",
  suspendedError: "এই অ্যাকাউন্ট সাসপেন্ডেড।",
  networkError: "নেটওয়ার্ক সমস্যা — কাজটি সম্পন্ন হয়নি। সংযোগ চেক করে আবার চেষ্টা করুন।",
  serverError: "সার্ভার সমস্যা — আবার চেষ্টা করুন।",
  validationError: "সার্ভার Profile-এর তথ্য গ্রহণ করেনি",
  deleteSuccess: "Profile মুছে ফেলা হয়েছে।",
  notFoundRefresh: "Profile টি আর নেই — তালিকা রিফ্রেশ করা হয়েছে।",
  deleteConfirm: (name: string, version: number) => `"${name}" (Version ${version}) ডাটাবেজ থেকে মুছে ফেলবেন? এটি আর ফেরানো যাবে না।`,
  duplicatedAs: (name: string) => `কপি তৈরি হয়েছে: "${name}"।`,
  templateBadge: "টেমপ্লেট", templateToggle: "পুনঃব্যবহারযোগ্য Template হিসেবে চিহ্নিত করুন",
  legacyTitle: "পুরনো Browser ডাটা পাওয়া গেছে",
  legacyBanner: (count: number) => `পুরনো Preview Storage থেকে ${count} টি Profile ডাটাবেজে Import করা যাবে। কিছু স্বয়ংক্রিয়ভাবে মুছে ফেলা হবে না।`,
  legacyInvalid: (count: number) => `${count} টি অপঠিত এন্ট্রি বাদ দেওয়া হয়েছে।`,
  legacyImport: "ডাটাবেজে Import করুন", legacyNotNow: "এখন নয়", importing: "Import হচ্ছে…",
  legacySummary: (imported: number, skipped: number, failed: number) => `Import সম্পন্ন: ${imported} টি Import হয়েছে, ${skipped} টি বাদ (একই নাম ও Version আগেই আছে), ${failed} টি ব্যর্থ। পুরনো Browser কপি রাখা হয়েছে।`,
};

const copy: Record<Locale, Copy> = { en, bn };

const featureOptions = ["Face Engine", "Clock", "Games", "Tilt Navigation", "Touch Navigation", "Voice Engine", "Wi-Fi"];

const emptyFormValues = (): ProfileFormValues => ({
  name: "",
  version: 1,
  config: {
    board: "ESP32-C3",
    display: "1.3-inch SH1106",
    audio: "Speaker",
    touch: true,
    imu: false,
    microphone: false,
    features: ["Face Engine", "Clock", "Touch Navigation"],
    pins: "OLED SDA=4, SCL=5\nTouch=2",
  },
  isTemplate: false,
});

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Reads the legacy preview-storage key WITHOUT touching it: entries that
 * still match the server config contract are offered for import; unreadable
 * entries are counted and skipped. The key itself is never modified here.
 */
function detectLegacyProfiles(): LegacyScan {
  try {
    const stored = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!stored) return { items: [], invalid: 0 };
    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed)) return { items: [], invalid: 0 };

    const items: LegacyProfile[] = [];
    let invalid = 0;
    for (const entry of parsed) {
      if (!isPlainObject(entry) || typeof entry.name !== "string" || entry.name.trim().length === 0) {
        invalid += 1;
        continue;
      }
      try {
        const config = parseProfileConfig({
          board: entry.board,
          display: entry.display,
          audio: entry.audio,
          touch: entry.touch,
          imu: entry.imu,
          microphone: entry.microphone,
          features: entry.features,
          pins: entry.pins,
        });
        /* Server-side name limit is 120 characters — trim to fit. */
        items.push({ name: entry.name.trim().slice(0, 120), config });
      } catch {
        invalid += 1;
      }
    }
    return { items, invalid };
  } catch {
    return { items: [], invalid: 0 };
  }
}

/** Maps API failures to bilingual, user-facing messages (no raw internals). */
function describeProfileError(error: unknown, locale: Locale): string {
  const c = copy[locale];
  if (!(error instanceof ProfileApiError)) return c.serverError;
  switch (error.code) {
    case "authentication_required":
      return c.authError;
    case "forbidden":
      return c.forbiddenError;
    case "account_suspended":
      return c.suspendedError;
    case "profile_name_version_conflict":
      return c.conflict;
    case "profile_not_found":
      return c.notFoundRefresh;
    case "network_error":
      return c.networkError;
    case "validation_failed":
      return error.detail ? `${c.validationError}: ${error.detail}` : c.validationError;
    default:
      return c.serverError;
  }
}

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

/**
 * Server-resolved viewer profile handed down by the admin page guard:
 * the Owner (role "owner", full console) or an admin with the permission
 * set granted by the Owner. The flags below only shape RENDERING — every
 * panel API enforces the same permission independently server-side.
 */
export type WorkspaceViewer = { role: "owner" | "admin"; permissions: string[] };

export function AdminWorkspace({ locale, viewer }: { locale: Locale; viewer?: WorkspaceViewer }) {
  const t = copy[locale];
  const isOwner = viewer?.role !== "admin";
  const grantedPermissions = viewer?.permissions ?? [];
  const canViewProfiles = isOwner || grantedPermissions.includes("hardwareProfiles.view");
  const canCreateProfiles = isOwner || grantedPermissions.includes("hardwareProfiles.create");
  const canEditProfiles = isOwner || grantedPermissions.includes("hardwareProfiles.edit");
  const canDeleteProfiles = isOwner || grantedPermissions.includes("hardwareProfiles.delete");
  const canViewAudit = isOwner || grantedPermissions.includes("auditLogs.view");
  const [active, setActive] = useState("overview");
  const [profiles, setProfiles] = useState<HardwareProfileRecord[]>([]);
  const [form, setForm] = useState<ProfileFormValues>(emptyFormValues());
  const [editing, setEditing] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [listState, setListState] = useState<"loading" | "ready" | "error">("loading");
  const [reloadToken, setReloadToken] = useState(0);
  const [busy, setBusy] = useState(false);
  const [legacyBusy, setLegacyBusy] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [legacy, setLegacy] = useState<LegacyScan | null>(null);

  /* Initial + manual reloads. All state changes happen after the await, so
   * no state is ever synchronized inside the effect body itself. Admins
   * without hardware-profile visibility never fetch profile data (their
   * render sites are gated by canViewProfiles), and the legacy
   * browser-storage import stays an Owner-only affordance. */
  useEffect(() => {
    if (!canViewProfiles) return;
    let active = true;
    (async () => {
      try {
        const items = await listProfiles();
        if (!active) return;
        setProfiles(items);
        setListState("ready");
        if (isOwner) {
          const legacyScan = detectLegacyProfiles();
          let dismissed = true;
          try {
            dismissed = window.sessionStorage.getItem(LEGACY_DISMISS_KEY) === "1";
          } catch { /* Session storage unavailable — keep the banner hidden. */ }
          if (legacyScan.items.length > 0 && !dismissed) setLegacy(legacyScan);
        }
      } catch {
        if (!active) return;
        setListState("error");
      }
    })();
    return () => {
      active = false;
    };
  }, [locale, reloadToken, canViewProfiles, isOwner]);

  function update<K extends keyof ProfileFormValues>(key: K, value: ProfileFormValues[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function toggleFeature(feature: string) {
    setForm((current) => ({
      ...current,
      config: {
        ...current.config,
        features: current.config.features.includes(feature)
          ? current.config.features.filter((item) => item !== feature)
          : [...current.config.features, feature],
      },
    }));
  }

  function resetForm() {
    setForm(emptyFormValues());
    setEditing(null);
    setNotice(null);
  }

  function refreshList() {
    setReloadToken((token) => token + 1);
  }

  function retryLoad() {
    setNotice(null);
    setListState("loading");
    setReloadToken((token) => token + 1);
  }

  async function saveProfile() {
    const name = form.name.trim();
    if (!name) {
      setNotice({ kind: "error", text: t.nameRequired });
      return;
    }
    /* Client-side (name, version) pre-check: the authoritative unique index
     * lives server-side, but its violation currently surfaces as a generic
     * 500 (reported to the Owner) — so conflicts are caught here first with
     * a clear, bilingual message. */
    if (hasNameVersionConflict(profiles, name, form.version, editing)) {
      setNotice({ kind: "error", text: t.conflict });
      return;
    }
    setBusy(true);
    try {
      if (editing) {
        /* PATCH never carries version/schemaVersion/createdBy: the server
         * preserves them, so an edit cannot overwrite another version. */
        await updateProfile(editing, toUpdatePayload({ ...form, name }));
      } else {
        await createProfile(toCreatePayload({ ...form, name }, { version: 1 }));
      }
      setForm(emptyFormValues());
      setEditing(null);
      setNotice({ kind: "success", text: t.savedDb });
      refreshList();
    } catch (error) {
      setNotice({ kind: "error", text: describeProfileError(error, locale) });
      if (error instanceof ProfileApiError && error.code === "profile_not_found") refreshList();
    } finally {
      setBusy(false);
    }
  }

  async function saveAsNewVersion() {
    const name = form.name.trim();
    if (!name) {
      setNotice({ kind: "error", text: t.nameRequired });
      return;
    }
    const source = profiles.find((item) => item.id === editing) ?? null;
    const nextVersion = (source ? source.version : form.version) + 1;
    if (hasNameVersionConflict(profiles, name, nextVersion)) {
      setNotice({ kind: "error", text: t.conflict });
      return;
    }
    setBusy(true);
    try {
      const created = await createProfile(
        toCreatePayload({ ...form, name }, { version: nextVersion, sourceProfileId: editing }),
      );
      setForm(emptyFormValues());
      setEditing(null);
      setNotice({ kind: "success", text: t.savedAsNew(created.version) });
      refreshList();
    } catch (error) {
      setNotice({ kind: "error", text: describeProfileError(error, locale) });
    } finally {
      setBusy(false);
    }
  }

  function loadProfile(profile: HardwareProfileRecord) {
    setForm(toFormValues(profile));
    setEditing(profile.id);
    setActive("profiles");
    setNotice({ kind: "info", text: t.loaded });
  }

  async function duplicateExisting(profile: HardwareProfileRecord) {
    const candidateName = `${profile.name} Copy`;
    if (hasNameVersionConflict(profiles, candidateName, 1)) {
      setNotice({ kind: "error", text: t.conflict });
      return;
    }
    setActionBusyId(profile.id);
    try {
      const created = await duplicateProfile(profile);
      setNotice({ kind: "success", text: t.duplicatedAs(created.name) });
      refreshList();
    } catch (error) {
      setNotice({ kind: "error", text: describeProfileError(error, locale) });
    } finally {
      setActionBusyId(null);
    }
  }

  async function removeProfile(profile: HardwareProfileRecord) {
    if (!window.confirm(t.deleteConfirm(profile.name, profile.version))) return;
    setActionBusyId(profile.id);
    try {
      await deleteProfile(profile.id);
      setNotice({ kind: "success", text: t.deleteSuccess });
      if (editing === profile.id) {
        setForm(emptyFormValues());
        setEditing(null);
      }
      refreshList();
    } catch (error) {
      setNotice({ kind: "error", text: describeProfileError(error, locale) });
      if (error instanceof ProfileApiError && error.code === "profile_not_found") refreshList();
    } finally {
      setActionBusyId(null);
    }
  }

  async function importLegacyProfiles() {
    if (!legacy || legacy.items.length === 0) return;
    const items = legacy.items;
    setLegacyBusy(true);
    /* (name, version 1) keys already present in the database are skipped
     * without a request, mirroring the conflict-safe import behavior. */
    const present = new Set(profiles.map((profile) => `${profile.name}|${profile.version}`));
    let imported = 0;
    let skipped = 0;
    let failed = 0;
    for (const item of items) {
      if (present.has(`${item.name}|1`)) {
        skipped += 1;
        continue;
      }
      try {
        await createProfile(toCreatePayload({ name: item.name, version: 1, config: item.config, isTemplate: false }, { version: 1 }));
        present.add(`${item.name}|1`);
        imported += 1;
      } catch (error) {
        if (error instanceof ProfileApiError && error.code === "profile_name_version_conflict") skipped += 1;
        else failed += 1;
      }
    }
    setLegacyBusy(false);
    setLegacy(null);
    try {
      window.sessionStorage.setItem(LEGACY_DISMISS_KEY, "1");
    } catch { /* Ignore unavailable session storage. */ }
    setNotice({
      kind: failed > 0 ? "error" : imported > 0 ? "success" : "info",
      text: t.legacySummary(imported, skipped, failed),
    });
    if (imported > 0 || failed > 0) refreshList();
  }

  function dismissLegacy() {
    try {
      window.sessionStorage.setItem(LEGACY_DISMISS_KEY, "1");
    } catch { /* Ignore unavailable session storage. */ }
    setLegacy(null);
  }

  const nav = [
    { id: "overview", label: t.overview, icon: "grid" as const },
    ...(canViewProfiles ? [{ id: "profiles", label: t.profiles, icon: "layers" as const }] : []),
    ...(isOwner
      ? [
          { id: "os", label: t.os, icon: "github" as const },
          { id: "devices", label: t.devices, icon: "box" as const },
          { id: "orders", label: t.orders, icon: "orders" as const },
          { id: "admins", label: t.admins, icon: "users" as const },
        ]
      : []),
    ...(canViewAudit ? [{ id: "audit", label: t.auditLog, icon: "check" as const }] : []),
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
              <div className="rounded-3xl bg-neutral-950 p-6 text-white sm:p-8"><p className="text-xs tracking-[.2em] text-neutral-400">{t.welcome.toUpperCase()}</p><div className="mt-3 flex flex-wrap items-end justify-between gap-4"><div><h2 className="font-display text-3xl font-semibold sm:text-4xl">{withBrand("KAQJ ROBO OS Center")}</h2><p className="mt-2 text-sm text-neutral-400">{withBrand(t.note)}</p></div>{canViewProfiles && <button onClick={() => setActive("profiles")} className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-3 text-sm font-semibold text-neutral-950"><Icon name="plus"/>{t.newProfile}</button>}</div></div>
              {canViewProfiles && <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[{label:t.saved,value:listState === "loading" ? "…" : String(profiles.length),icon:"layers" as const},{label:t.board,value:"2",icon:"cpu" as const},{label:t.pipeline,value:t.waiting,icon:"radio" as const},{label:t.github,value:t.notConnected,icon:"github" as const}].map((item)=><div key={item.label} className="rounded-2xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900/60"><div className="mb-4 flex items-center justify-between text-neutral-500"><span className="text-xs">{item.label}</span><Icon name={item.icon}/></div><p className="text-xl font-semibold">{item.value}</p></div>)}</div>}
              {(canViewProfiles || isOwner) && <div className={`grid gap-4 ${canViewProfiles && isOwner ? "xl:grid-cols-2" : ""}`}>{canViewProfiles && <button onClick={() => setActive("profiles")} className="rounded-3xl border border-neutral-200 bg-white p-6 text-left transition hover:border-neutral-400 dark:border-neutral-800 dark:bg-neutral-900/60 dark:hover:border-neutral-600"><div className="mb-5 grid size-11 place-items-center rounded-2xl bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"><Icon name="layers"/></div><h3 className="text-lg font-semibold">{t.profileTitle}</h3><p className="mt-2 text-sm text-neutral-500">{t.profileDesc}</p><span className="mt-5 inline-flex items-center gap-2 text-sm font-medium">{t.view}<Icon name="arrow"/></span></button>}{isOwner && <button onClick={() => setActive("os")} className="rounded-3xl border border-neutral-200 bg-white p-6 text-left transition hover:border-neutral-400 dark:border-neutral-800 dark:bg-neutral-900/60 dark:hover:border-neutral-600"><div className="mb-5 grid size-11 place-items-center rounded-2xl bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"><Icon name="github"/></div><h3 className="text-lg font-semibold">{t.releaseTitle}</h3><p className="mt-2 text-sm text-neutral-500">{t.releaseDesc}</p><span className="mt-5 inline-flex items-center gap-2 text-sm font-medium">{t.view}<Icon name="arrow"/></span></button>}</div>}
            </>}

            {active === "profiles" && <>
              <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs tracking-[.2em] text-neutral-500">{t.builder.toUpperCase()}</p><h2 className="mt-2 text-2xl font-semibold">{t.profileTitle}</h2><p className="mt-2 text-sm text-neutral-500">{t.profileDesc}</p></div><span className="rounded-full border border-neutral-200 px-3 py-1.5 text-xs text-neutral-500 dark:border-neutral-800">{t.storage}</span></div>

              {legacy && legacy.items.length > 0 && (
                <div role="status" aria-live="polite" className="rounded-2xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/30">
                  <p className="text-sm font-medium">{t.legacyTitle}</p>
                  <p className="mt-1 text-xs leading-5 text-neutral-600 dark:text-neutral-300">{t.legacyBanner(legacy.items.length)}{legacy.invalid > 0 ? ` ${t.legacyInvalid(legacy.invalid)}` : ""}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button onClick={importLegacyProfiles} disabled={legacyBusy} aria-busy={legacyBusy} className="rounded-full bg-neutral-950 px-4 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white dark:text-neutral-950">{legacyBusy ? t.importing : t.legacyImport}</button>
                    <button onClick={dismissLegacy} disabled={legacyBusy} className="rounded-full border border-neutral-300 px-4 py-2 text-xs disabled:opacity-50 dark:border-neutral-700">{t.legacyNotNow}</button>
                  </div>
                </div>
              )}

              <div className={canCreateProfiles || canEditProfiles ? "grid gap-5 xl:grid-cols-[1.15fr_.85fr]" : ""}>
                {(canCreateProfiles || canEditProfiles) && <div className="rounded-3xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900/60 sm:p-7">
                  <div className="mb-6 flex items-center justify-between"><h3 className="font-semibold">{t.builder}</h3><span className="text-xs text-neutral-500">{editing ? `${t.edit} · v${form.version}` : t.newProfile}</span></div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="sm:col-span-2"><span className="mb-2 block text-xs text-neutral-500">{t.profileName}</span><input value={form.name} onChange={(e) => update("name", e.target.value)} placeholder="e.g. QUBI Basic" className="w-full rounded-xl border border-neutral-200 bg-transparent px-4 py-3 text-sm outline-none focus:border-neutral-500 dark:border-neutral-700"/></label>
                    <label><span className="mb-2 block text-xs text-neutral-500">{t.boardLabel}</span><select value={form.config.board} onChange={(e) => update("config", { ...form.config, board: e.target.value })} className="w-full rounded-xl border border-neutral-200 bg-transparent px-3 py-3 text-sm dark:border-neutral-700"><option>ESP32-C3</option><option>ESP32-S3</option></select></label>
                    <label><span className="mb-2 block text-xs text-neutral-500">{t.displayLabel}</span><select value={form.config.display} onChange={(e) => update("config", { ...form.config, display: e.target.value })} className="w-full rounded-xl border border-neutral-200 bg-transparent px-3 py-3 text-sm dark:border-neutral-700"><option>1.3-inch SH1106</option><option>0.96-inch SSD1306</option><option>1.3-inch SSD1306</option><option>None</option></select></label>
                    <label className="sm:col-span-2"><span className="mb-2 block text-xs text-neutral-500">{t.audioLabel}</span><select value={form.config.audio} onChange={(e) => update("config", { ...form.config, audio: e.target.value })} className="w-full rounded-xl border border-neutral-200 bg-transparent px-3 py-3 text-sm dark:border-neutral-700"><option>Speaker</option><option>Buzzer</option><option>None</option></select></label>
                  </div>
                  <div className="my-6 h-px bg-neutral-100 dark:bg-neutral-800"/>
                  <div className="grid gap-3 sm:grid-cols-3">{[{key:"touch" as const,label:t.touch},{key:"imu" as const,label:t.imu},{key:"microphone" as const,label:t.mic}].map((item)=><label key={item.key} className="flex items-center gap-3 rounded-xl border border-neutral-200 p-3 text-sm dark:border-neutral-800"><input type="checkbox" checked={form.config[item.key]} onChange={(e) => update("config", { ...form.config, [item.key]: e.target.checked })} className="size-4 accent-neutral-900 dark:accent-white"/>{item.label}</label>)}</div>
                  <div className="my-6 h-px bg-neutral-100 dark:bg-neutral-800"/>
                  <p className="mb-3 text-xs text-neutral-500">{t.features}</p><div className="grid gap-2 sm:grid-cols-2">{featureOptions.map((feature)=><label key={feature} className="flex items-center gap-3 rounded-xl bg-neutral-50 px-3 py-2.5 text-sm dark:bg-neutral-950"><input type="checkbox" checked={form.config.features.includes(feature)} onChange={() => toggleFeature(feature)} className="size-4 accent-neutral-900 dark:accent-white"/>{feature}</label>)}</div>
                  <label className="mt-4 flex items-center gap-3 rounded-xl border border-neutral-200 p-3 text-sm dark:border-neutral-800"><input type="checkbox" checked={form.isTemplate} onChange={(e) => update("isTemplate", e.target.checked)} className="size-4 accent-neutral-900 dark:accent-white"/>{t.templateToggle}</label>
                  <label className="mt-6 block"><span className="mb-2 block text-xs text-neutral-500">{t.pins}</span><textarea value={form.config.pins} onChange={(e) => update("config", { ...form.config, pins: e.target.value })} rows={4} placeholder={t.pinsHint} className="w-full resize-y rounded-xl border border-neutral-200 bg-transparent px-4 py-3 font-mono text-xs outline-none focus:border-neutral-500 dark:border-neutral-700"/></label>
                  {notice && <p role="status" aria-live="polite" className={`mt-4 rounded-xl px-4 py-3 text-xs ${notice.kind === "error" ? "border border-red-200 bg-red-50 text-red-600 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400" : "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300"}`}>{notice.text}</p>}
                  <div className="mt-5 flex flex-wrap gap-2">
                    <button onClick={saveProfile} disabled={busy} aria-busy={busy} className="inline-flex items-center gap-2 rounded-full bg-neutral-950 px-5 py-3 text-sm font-semibold text-white hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"><Icon name="save"/>{busy ? t.saving : t.save}</button>
                    {editing && canCreateProfiles && <button onClick={saveAsNewVersion} disabled={busy} aria-busy={busy} className="rounded-full border border-neutral-300 px-5 py-3 text-sm disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-600">{busy ? t.savingNewVersion : t.saveAsNewVersion}</button>}
                    <button onClick={resetForm} disabled={busy} className="rounded-full border border-neutral-200 px-5 py-3 text-sm disabled:opacity-50 dark:border-neutral-700">{t.cancel}</button>
                  </div>
                </div>}
                <div className="rounded-3xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900/60 sm:p-6">
                  <div className="mb-5 flex items-center justify-between"><h3 className="font-semibold">{t.savedList}</h3><span className="rounded-full bg-neutral-100 px-2.5 py-1 text-xs text-neutral-500 dark:bg-neutral-800">{listState === "loading" ? "…" : profiles.length}</span></div>
                  {listState === "loading" ? (
                    <div className="grid min-h-56 place-items-center rounded-2xl border border-dashed border-neutral-200 px-5 text-center dark:border-neutral-800"><p role="status" aria-live="polite" className="text-sm text-neutral-500">{t.loadingProfiles}</p></div>
                  ) : listState === "error" ? (
                    <div role="alert" className="grid min-h-56 place-items-center rounded-2xl border border-dashed border-red-200 bg-red-50 px-5 text-center dark:border-red-900 dark:bg-red-950/30"><div><p className="text-sm font-medium text-red-600 dark:text-red-400">{t.loadFailed}</p><button onClick={retryLoad} className="mt-3 rounded-full border border-red-300 px-4 py-2 text-xs font-medium text-red-600 hover:bg-red-100 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-950">{t.retry}</button></div></div>
                  ) : profiles.length === 0 ? (
                    <div className="grid min-h-56 place-items-center rounded-2xl border border-dashed border-neutral-200 px-5 text-center dark:border-neutral-800"><div><div className="mx-auto mb-3 grid size-11 place-items-center rounded-2xl bg-neutral-100 text-neutral-500 dark:bg-neutral-800"><Icon name="layers"/></div><p className="text-sm font-medium">{t.noProfiles}</p><p className="mt-2 text-xs leading-5 text-neutral-500">{t.noProfilesText}</p></div></div>
                  ) : (
                    <div className="space-y-3">
                      {profiles.map((profile) => (
                        <div key={profile.id} className="rounded-2xl border border-neutral-200 p-4 dark:border-neutral-800" aria-busy={actionBusyId === profile.id}>
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <p className="font-semibold">{profile.name}</p>
                              <p className="mt-1 text-xs text-neutral-500">{profile.config.board} · {profile.config.display}</p>
                              <p className="mt-1 text-xs text-neutral-500">{profile.config.audio} · {[profile.config.touch && "Touch",profile.config.imu && "IMU",profile.config.microphone && "Mic"].filter(Boolean).join(" / ") || "No optional sensors"}</p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {profile.isTemplate && <span className="rounded-full bg-neutral-950 px-2 py-1 text-[10px] font-medium text-white dark:bg-white dark:text-neutral-950">{t.templateBadge}</span>}
                              <span className="rounded-full bg-neutral-100 px-2 py-1 text-[10px] text-neutral-500 dark:bg-neutral-800">v{profile.version}</span>
                            </div>
                          </div>
                          <div className="mt-4 flex flex-wrap gap-2">
                            {canEditProfiles && <button onClick={() => loadProfile(profile)} disabled={actionBusyId === profile.id || busy} className="rounded-full bg-neutral-950 px-3 py-2 text-xs font-medium text-white disabled:opacity-50 dark:bg-white dark:text-neutral-950">{t.load}</button>}
                            {canCreateProfiles && <button onClick={() => duplicateExisting(profile)} disabled={actionBusyId === profile.id || busy} aria-label={`${t.duplicate} ${profile.name} v${profile.version}`} className="rounded-full border border-neutral-200 p-2 disabled:opacity-50 dark:border-neutral-700"><Icon name="copy"/></button>}
                            {canEditProfiles && <button onClick={() => loadProfile(profile)} disabled={actionBusyId === profile.id || busy} aria-label={`${t.edit} ${profile.name} v${profile.version}`} className="rounded-full border border-neutral-200 p-2 disabled:opacity-50 dark:border-neutral-700"><Icon name="edit"/></button>}
                            {canDeleteProfiles && <button onClick={() => removeProfile(profile)} disabled={actionBusyId === profile.id || busy} aria-label={`${t.delete} ${profile.name} v${profile.version}`} className="rounded-full border border-neutral-200 p-2 text-red-500 disabled:opacity-50 dark:border-neutral-700"><Icon name="trash"/></button>}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>}

            {active === "os" && <div className="space-y-5"><div><p className="text-xs tracking-[.2em] text-neutral-500">GITHUB · RELEASES · BUILDS</p><h2 className="mt-2 text-2xl font-semibold">{t.releaseTitle}</h2><p className="mt-2 max-w-2xl text-sm text-neutral-500">{t.releaseDesc}</p></div><div className="rounded-3xl border border-neutral-200 bg-white p-6 dark:border-neutral-800 dark:bg-neutral-900/60"><div className="flex items-center gap-3"><div className="grid size-11 place-items-center rounded-2xl bg-neutral-100 dark:bg-neutral-800"><Icon name="github"/></div><div><p className="font-semibold">asib-hossain / KAQJ-ROBO-MINI-OS</p><p className="text-xs text-neutral-500">{t.repo}</p></div><span className="ml-auto rounded-full border border-neutral-200 px-3 py-1 text-xs text-neutral-500 dark:border-neutral-700">{t.notConnected}</span></div><div className="mt-6 grid gap-3 sm:grid-cols-3">{[t.branch,t.latest,t.workflow].map((label)=><div key={label} className="rounded-2xl bg-neutral-50 p-4 dark:bg-neutral-950"><p className="text-xs text-neutral-500">{label}</p><p className="mt-2 text-sm font-medium">{t.waiting}</p></div>)}</div></div><p className="rounded-2xl bg-neutral-100 p-4 text-xs leading-5 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">{t.waiting}: GitHub API, repository permissions, CI workflow and release manifest are not connected in this UI-only milestone.</p></div>}

            {(active === "devices" || active === "orders") && <div className="rounded-3xl border border-neutral-200 bg-white p-8 dark:border-neutral-800 dark:bg-neutral-900/60"><div className="mb-4 grid size-12 place-items-center rounded-2xl bg-neutral-100 text-neutral-500 dark:bg-neutral-800"><Icon name={active === "devices" ? "box" : "orders"}/></div><h2 className="text-2xl font-semibold">{active === "devices" ? t.devices : t.orders}</h2><p className="mt-2 text-sm text-neutral-500">{t.waiting}. Backend integration is planned for a later milestone.</p></div>}

            {active === "admins" && <AdminManagement locale={locale} />}

            {active === "audit" && <AdminAuditTrail locale={locale} />}
          </section>
        </div>
      </div>
    </main>
  );
}
