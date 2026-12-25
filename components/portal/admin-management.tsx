"use client";

import { useEffect, useMemo, useState } from "react";

import {
  AdminManagementApiError,
  getManagedUser,
  listAdminAuditLogs,
  listManagedUsers,
  promoteCustomerToAdmin,
  revokeAdminAccess,
  suspendAdminAccess,
  unsuspendAdminAccess,
  updateAdminPermissions,
  type AdminAuditRecord,
  type AdminRoleCounts,
  type ManagedUserRecord,
} from "@/lib/api/admin-management";
import {
  PANEL_PERMISSION_CATALOG,
  panelPermissionsByModule,
  type PanelPermissionDefinition,
} from "@/lib/admin/permissions";

type Locale = "bn" | "en";

/**
 * Admin Phase 2 — Owner-only Admin Management section (Admin Panel →
 * Admin Management). The server owns every decision: this UI only renders
 * what the API returns and never sends identity/authorization fields
 * (actor, role, permission source of truth all live server-side).
 *
 * Sensitive actions (promote, permission save, suspend, revoke) always
 * require an explicit confirmation dialog before the request fires, and
 * every executed change is visible in the immutable audit trail.
 */

type Notice = { kind: "info" | "success" | "error"; text: string };

const MODULE_LABELS: Record<string, { en: string; bn: string }> = {
  dashboard: { en: "Dashboard", bn: "ড্যাশবোর্ড" },
  userManagement: { en: "User Management", bn: "ইউজার ম্যানেজমেন্ট" },
  robotModels: { en: "Robot Models", bn: "রোবট মডেল" },
  hardwareProfiles: { en: "Hardware Profiles", bn: "Hardware Profiles" },
  osBuilder: { en: "OS Builder", bn: "OS Builder" },
  brandManagement: { en: "Brand Management", bn: "ব্র্যান্ড ম্যানেজমেন্ট" },
  firmwareReleases: { en: "Firmware Releases", bn: "ফার্মওয়্যার রিলিজ" },
  auditLogs: { en: "Audit Logs", bn: "অডিট লগ" },
  platformSettings: { en: "Platform Settings", bn: "প্ল্যাটফর্ম সেটিংস" },
};

const ACTION_LABELS: Record<string, { en: string; bn: string }> = {
  admin_promoted: { en: "Promoted to admin", bn: "অ্যাডমিন পদে উন্নীত" },
  admin_permissions_updated: { en: "Permissions updated", bn: "পারমিশন আপডেট হয়েছে" },
  admin_revoked: { en: "Admin access revoked", bn: "অ্যাডমিন অ্যাক্সেস বাতিল" },
  admin_suspended: { en: "Admin suspended", bn: "অ্যাডমিন সাসপেন্ডেড" },
  admin_unsuspended: { en: "Admin unsuspended", bn: "সাসপেনশন তুলে নেওয়া হয়েছে" },
  owner_bootstrap_completed: { en: "Owner bootstrap completed", bn: "ওনার বুটস্ট্র্যাপ সম্পন্ন হয়েছে" },
  owner_bootstrap_refused: { en: "Owner bootstrap refused", bn: "ওনার বুটস্ট্র্যাপ প্রত্যাখ্যাত হয়েছে" },
};

const en = {
  eyebrow: "ADMIN MANAGEMENT", title: "Admins & permissions", subtitle: "Promote verified customers, assign granular permissions and revoke access. Every change is recorded in the audit trail.",
  searchLabel: "Search by email, name or account ID", searchPlaceholder: "e.g. name, email or id", searchButton: "Search", resetButton: "Reset",
  filterAll: "All", filterAdmins: "Admins", filterCustomers: "Customers", filterOwners: "Owners",
  countsAdmins: "Admins", countsCustomers: "Customers", countsOwners: "Owners",
  columnAccount: "Account", columnRole: "Role", columnStatus: "Status", columnPermissions: "Permissions", columnPromoted: "Promotion", columnActions: "Actions",
  roleOwner: "Owner", roleAdmin: "Admin", roleCustomer: "Customer",
  verified: "Verified", unverified: "Unverified", active: "Active", suspended: "Suspended",
  noPermissions: "No permissions", permissionCount: (n: number) => `${n} permission${n === 1 ? "" : "s"}`,
  promotedBy: "by", promotedNever: "—",
  loading: "Loading accounts…", loadFailed: "Could not load accounts.", retry: "Try again",
  emptyList: "No accounts match this filter.",
  promote: "Promote", promoteTitle: "Promote to admin", promoteText: (email: string) => `Grant admin panel access to ${email}? New admins start with NO permissions — they see nothing until you assign permissions individually.`,
  promoteConfirm: "Promote to admin", promoteDisabledUnverified: "Email not verified — cannot promote", promoteDisabledSuspended: "Account suspended — cannot promote",
  permissions: "Permissions", permissionsTitle: "Edit admin permissions", permissionsText: (email: string) => `Select what ${email} may access in the Admin Panel. Changes apply on the next request and are audit-logged.`,
  savePermissions: "Save permissions", noModules: "No permission modules defined.",
  history: "History", historyTitle: "Admin activity history", historyEmpty: "No recorded activity for this account yet.", historyClose: "Close",
  suspend: "Suspend", suspendTitle: "Suspend admin", suspendText: (email: string) => `Suspend ${email}'s admin access? Their sessions are revoked immediately and all panel access is blocked until you unsuspend.`,
  suspendReason: "Reason (optional)", suspendConfirm: "Suspend admin",
  unsuspend: "Unsuspend", unsuspendTitle: "Unsuspend admin", unsuspendText: (email: string) => `Restore panel access for ${email}? Their previously assigned permissions stay unchanged.`,
  unsuspendConfirm: "Unsuspend admin",
  revoke: "Revoke", revokeTitle: "Revoke admin access", revokeText: (email: string) => `Revoke admin access for ${email}? The account returns to a regular customer, loses all permissions and its panel access immediately.`,
  revokeConfirm: "Revoke admin access", revokeIrreversible: "The action is audit-logged and can be repeated later, but permissions must be re-assigned after a new promotion.",
  ownerProtected: "Owner accounts are managed out-of-band and cannot be modified here.",
  confirmLabel: "Confirm", cancelLabel: "Cancel", close: "Close",
  busy: "Working…", donePromoted: "Admin access granted with no permissions.", donePermissions: "Permissions saved.", doneRevoked: "Admin access revoked.", doneSuspended: "Admin suspended.", doneUnsuspended: "Suspension lifted.",
  viewerIsTarget: "This is your own account — actions are not available on it in this dialog.",
};

const bn = {
  eyebrow: "অ্যাডমিন ম্যানেজমেন্ট", title: "অ্যাডমিন ও পারমিশন", subtitle: "ভেরিফাইড কাস্টমারদের অ্যাডমিন করুন, বিস্তারিত পারমিশন দিন এবং অ্যাক্সেস বাতিল করুন। প্রতিটি পরিবর্তন অডিট ট্রেইলে সংরক্ষিত হয়।",
  searchLabel: "ইমেইল, নাম বা অ্যাকাউন্ট আইডি দিয়ে খুঁজুন", searchPlaceholder: "যেমন: নাম, ইমেইল বা আইডি", searchButton: "খুঁজুন", resetButton: "রিসেট",
  filterAll: "সব", filterAdmins: "অ্যাডমিন", filterCustomers: "কাস্টমার", filterOwners: "ওনার",
  countsAdmins: "অ্যাডমিন", countsCustomers: "কাস্টমার", countsOwners: "ওনার",
  columnAccount: "অ্যাকাউন্ট", columnRole: "রোল", columnStatus: "স্ট্যাটাস", columnPermissions: "পারমিশন", columnPromoted: "প্রমোশন", columnActions: "অ্যাকশন",
  roleOwner: "ওনার", roleAdmin: "অ্যাডমিন", roleCustomer: "কাস্টমার",
  verified: "ভেরিফাইড", unverified: "অভেরিফাইড", active: "সক্রিয়", suspended: "সাসপেন্ডেড",
  noPermissions: "কোনো পারমিশন নেই", permissionCount: (n: number) => `${n}টি পারমিশন`,
  promotedBy: "দ্বারা", promotedNever: "—",
  loading: "অ্যাকাউন্ট লোড হচ্ছে…", loadFailed: "অ্যাকাউন্ট লোড করা যায়নি।", retry: "আবার চেষ্টা করুন",
  emptyList: "এই ফিল্টারে কোনো অ্যাকাউন্ট মেলেনি।",
  promote: "প্রমোট", promoteTitle: "অ্যাডমিন পদে উন্নীত করুন", promoteText: (email: string) => `${email}-কে অ্যাডমিন প্যানেল অ্যাক্সেস দেবেন? নতুন অ্যাডমিন শূন্য পারমিশন নিয়ে শুরু করে — আপনি আলাদাভাবে পারমিশন না দেওয়া পর্যন্ত তারা কিছু দেখতে পাবে না।`,
  promoteConfirm: "অ্যাডমিন করুন", promoteDisabledUnverified: "ইমেইল ভেরিফাইড নয় — প্রমোট করা যাবে না", promoteDisabledSuspended: "অ্যাকাউন্ট সাসপেন্ডেড — প্রমোট করা যাবে না",
  permissions: "পারমিশন", permissionsTitle: "অ্যাডমিন পারমিশন সম্পাদনা", permissionsText: (email: string) => `${email} অ্যাডমিন প্যানেলে কী ব্যবহার করতে পারবে তা নির্বাচন করুন। পরিবর্তন পরবর্তী রিকোয়েস্টে প্রযোজ্য হবে এবং অডিট লগে সংরক্ষিত হবে।`,
  savePermissions: "পারমিশন সেভ করুন", noModules: "কোনো পারমিশন মডিউল সংজ্ঞায়িত নয়।",
  history: "ইতিহাস", historyTitle: "অ্যাডমিন কার্যক্রমের ইতিহাস", historyEmpty: "এই অ্যাকাউন্টের জন্য এখনো কোনো রেকর্ড নেই।", historyClose: "বন্ধ করুন",
  suspend: "সাসপেন্ড", suspendTitle: "অ্যাডমিন সাসপেন্ড", suspendText: (email: string) => `${email}-এর অ্যাডমিন অ্যাক্সেস সাসপেন্ড করবেন? তার সেশনগুলো সাথে সাথে বাতিল হবে এবং আপনি আনসাসপেন্ড না করা পর্যন্ত প্যানেল অ্যাক্সেস বন্ধ থাকবে।`,
  suspendReason: "কারণ (ঐচ্ছিক)", suspendConfirm: "সাসপেন্ড করুন",
  unsuspend: "আনসাসপেন্ড", unsuspendTitle: "আনসাসপেন্ড", unsuspendText: (email: string) => `${email}-এর প্যানেল অ্যাক্সেস পুনরুদ্ধার করবেন? আগের পারমিশন অপরিবর্তিত থাকবে।`,
  unsuspendConfirm: "আনসাসপেন্ড করুন",
  revoke: "বাতিল", revokeTitle: "অ্যাডমিন অ্যাক্সেস বাতিল", revokeText: (email: string) => `${email}-এর অ্যাডমিন অ্যাক্সেস বাতিল করবেন? অ্যাকাউন্টটি সাধারণ কাস্টমারে ফিরে যাবে, সব পারমিশন হারাবে এবং প্যানেল অ্যাক্সেস সাথে সাথে বন্ধ হবে।`,
  revokeConfirm: "অ্যাডমিন অ্যাক্সেস বাতিল করুন", revokeIrreversible: "কাজটি অডিট লগে সংরক্ষিত হবে; পরে আবার প্রমোট করলে পারমিশন নতুন করে দিতে হবে।",
  ownerProtected: "ওনার অ্যাকাউন্ট আলাদাভাবে পরিচালিত হয় — এখানে পরিবর্তন করা যাবে না।",
  confirmLabel: "নিশ্চিত করুন", cancelLabel: "বাতিল", close: "বন্ধ",
  busy: "কাজ চলছে…", donePromoted: "অ্যাডমিন অ্যাক্সেস দেওয়া হয়েছে (কোনো পারমিশন নেই)।", donePermissions: "পারমিশন সেভ হয়েছে।", doneRevoked: "অ্যাডমিন অ্যাক্সেস বাতিল হয়েছে।", doneSuspended: "অ্যাডমিন সাসপেন্ড হয়েছে।", doneUnsuspended: "সাসপেনশন তুলে নেওয়া হয়েছে।",
  viewerIsTarget: "এটি আপনার নিজের অ্যাকাউন্ট।",
};

function formatDateTime(iso: string, locale: Locale): string {
  try {
    return new Date(iso).toLocaleString(locale === "bn" ? "bn-BD" : "en-GB", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return iso;
  }
}

function describeAudit(entry: AdminAuditRecord, locale: Locale): string {
  const details = entry.details;
  const parts: string[] = [];
  if (typeof details.targetEmail === "string") parts.push(details.targetEmail);
  if (typeof details.reason === "string" && details.reason.length > 0) {
    parts.push(`“${details.reason}”`);
  }
  if (Array.isArray(details.permissionsAfter)) {
    const before = Array.isArray(details.permissionsBefore) ? (details.permissionsBefore as string[]).length : 0;
    const after = (details.permissionsAfter as string[]).length;
    parts.push(locale === "bn" ? `পারমিশন: ${before} → ${after}` : `permissions: ${before} → ${after}`);
  }
  if (typeof details.actorEmail === "string" && details.actorEmail) {
    parts.push(locale === "bn" ? `প্রদানকারী: ${details.actorEmail}` : `by ${details.actorEmail}`);
  }
  return parts.join(" · ");
}

function isActiveBanned(user: ManagedUserRecord): boolean {
  return user.banned;
}

/** Groups catalog entries by module for the permission editor. */
function usePermissionGroups() {
  return useMemo(() => panelPermissionsByModule(), []);
}

export function AdminManagement({ locale }: { locale: Locale }) {
  const t = locale === "bn" ? bn : en;

  const [users, setUsers] = useState<ManagedUserRecord[] | null>(null);
  const [counts, setCounts] = useState<AdminRoleCounts | null>(null);
  const [listState, setListState] = useState<"loading" | "ready" | "error">("loading");
  const [reloadToken, setReloadToken] = useState(0);

  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | "admin" | "customer" | "owner">("all");

  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);

  /* Confirmation dialogs — only one open at a time. */
  const [promoteTarget, setPromoteTarget] = useState<ManagedUserRecord | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<ManagedUserRecord | null>(null);
  const [suspendTarget, setSuspendTarget] = useState<ManagedUserRecord | null>(null);
  const [suspendReason, setSuspendReason] = useState("");
  const [unsuspendTarget, setUnsuspendTarget] = useState<ManagedUserRecord | null>(null);
  const [historyTarget, setHistoryTarget] = useState<ManagedUserRecord | null>(null);
  const [historyEntries, setHistoryEntries] = useState<AdminAuditRecord[] | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);

  /* Permission editor state. */
  const [permsTarget, setPermsTarget] = useState<ManagedUserRecord | null>(null);
  const [permsDraft, setPermsDraft] = useState<Set<string>>(new Set());
  const permissionGroups = usePermissionGroups();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const result = await listManagedUsers({
          search: appliedSearch,
          role: roleFilter,
        });
        if (cancelled) return;
        setUsers(result.items);
        setCounts(result.counts);
        setListState("ready");
      } catch (error) {
        if (cancelled) return;
        setListState("error");
        if (error instanceof AdminManagementApiError) {
          setNotice({ kind: "error", text: error.message });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [appliedSearch, roleFilter, reloadToken]);

  const reload = () => setReloadToken((token) => token + 1);

  const openHistory = async (user: ManagedUserRecord) => {
    setHistoryTarget(user);
    setHistoryEntries(null);
    setHistoryLoading(true);
    try {
      const detail = await getManagedUser(user.id);
      setHistoryEntries(detail.activity);
    } catch (error) {
      if (error instanceof AdminManagementApiError) {
        setNotice({ kind: "error", text: error.message });
      } else {
        setNotice({ kind: "error", text: t.loadFailed });
      }
      setHistoryTarget(null);
    } finally {
      setHistoryLoading(false);
    }
  };

  const openPermissions = (user: ManagedUserRecord) => {
    setPermsTarget(user);
    setPermsDraft(new Set(user.admin?.permissions ?? []));
  };

  const toggleDraft = (key: string) => {
    setPermsDraft((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const savePermissions = async () => {
    if (!permsTarget) return;
    setBusy(true);
    try {
      /* Catalog order is enforced here — identical to the server's canonical order. */
      const ordered = PANEL_PERMISSION_CATALOG.filter((entry) => permsDraft.has(entry.key)).map(
        (entry) => entry.key,
      );
      await updateAdminPermissions(permsTarget.id, ordered);
      setNotice({ kind: "success", text: t.donePermissions });
      setPermsTarget(null);
      reload();
    } catch (error) {
      if (error instanceof AdminManagementApiError) {
        setNotice({ kind: "error", text: error.message });
      }
    } finally {
      setBusy(false);
    }
  };

  const runAction = async (action: () => Promise<unknown>, successText: string, close: () => void) => {
    setBusy(true);
    try {
      await action();
      setNotice({ kind: "success", text: successText });
      close();
      reload();
    } catch (error) {
      if (error instanceof AdminManagementApiError) {
        setNotice({ kind: "error", text: error.message });
      } else {
        setNotice({ kind: "error", text: t.loadFailed });
      }
    } finally {
      setBusy(false);
    }
  };

  const roleBadge = (role: string) => {
    const label = role === "owner" ? t.roleOwner : role === "admin" ? t.roleAdmin : t.roleCustomer;
    const style =
      role === "owner"
        ? "bg-neutral-950 text-white dark:bg-white dark:text-neutral-950"
        : role === "admin"
          ? "bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-100"
          : "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300";
    return <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${style}`}>{label}</span>;
  };

  const statusBadges = (user: ManagedUserRecord) => (
    <>
      <span className={`rounded-full px-2.5 py-1 text-xs ${user.emailVerified ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100" : "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100"}`}>
        {user.emailVerified ? `✓ ${t.verified}` : t.unverified}
      </span>
      {isActiveBanned(user) && (
        <span className="rounded-full bg-red-100 px-2.5 py-1 text-xs text-red-900 dark:bg-red-950 dark:text-red-100">
          {t.suspended}
        </span>
      )}
    </>
  );

  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs tracking-[.2em] text-neutral-500">{t.eyebrow}</p>
        <h2 className="mt-2 text-2xl font-semibold">{t.title}</h2>
        <p className="mt-2 max-w-2xl text-sm text-neutral-500">{t.subtitle}</p>
      </div>

      {notice && (
        <div
          className={`rounded-2xl px-4 py-3 text-sm ${
            notice.kind === "success"
              ? "bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100"
              : notice.kind === "error"
                ? "bg-red-50 text-red-900 dark:bg-red-950 dark:text-red-100"
                : "bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
          }`}
        >
          {notice.text}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        {[
          { label: t.countsAdmins, value: counts ? String(counts.admin) : "…" },
          { label: t.countsCustomers, value: counts ? String(counts.customer) : "…" },
          { label: t.countsOwners, value: counts ? String(counts.owner) : "…" },
        ].map((item) => (
          <div key={item.label} className="rounded-2xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900/60">
            <p className="text-xs text-neutral-500">{item.label}</p>
            <p className="mt-2 text-xl font-semibold">{item.value}</p>
          </div>
        ))}
      </div>

      <div className="rounded-3xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900/60 sm:p-6">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            setAppliedSearch(searchInput.trim());
          }}
        >
          <label className="min-w-[240px] flex-1 text-sm">
            <span className="mb-1.5 block text-xs font-medium text-neutral-500">{t.searchLabel}</span>
            <input
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder={t.searchPlaceholder}
              maxLength={100}
              className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-neutral-500 dark:border-neutral-700 dark:bg-neutral-950"
            />
          </label>
          <button type="submit" className="rounded-xl bg-neutral-950 px-4 py-2.5 text-sm font-semibold text-white dark:bg-white dark:text-neutral-950">
            {t.searchButton}
          </button>
          <button
            type="button"
            onClick={() => {
              setSearchInput("");
              setAppliedSearch("");
              setRoleFilter("all");
            }}
            className="rounded-xl border border-neutral-200 px-4 py-2.5 text-sm font-medium text-neutral-600 dark:border-neutral-700 dark:text-neutral-300"
          >
            {t.resetButton}
          </button>
        </form>

        <div className="mt-4 flex flex-wrap gap-2">
          {([
            ["all", t.filterAll],
            ["admin", t.filterAdmins],
            ["customer", t.filterCustomers],
            ["owner", t.filterOwners],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              onClick={() => setRoleFilter(value)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                roleFilter === value
                  ? "bg-neutral-950 text-white dark:bg-white dark:text-neutral-950"
                  : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="mt-5">
          {listState === "loading" && <p className="py-6 text-center text-sm text-neutral-500">{t.loading}</p>}
          {listState === "error" && (
            <div className="py-6 text-center">
              <p className="text-sm text-red-700 dark:text-red-300">{t.loadFailed}</p>
              <button onClick={reload} className="mt-3 rounded-xl border border-neutral-200 px-4 py-2 text-sm dark:border-neutral-700">
                {t.retry}
              </button>
            </div>
          )}
          {listState === "ready" && users !== null && (
            users.length === 0 ? (
              <p className="py-6 text-center text-sm text-neutral-500">{t.emptyList}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-neutral-200 text-xs uppercase tracking-wide text-neutral-500 dark:border-neutral-800">
                      <th className="px-3 py-3 font-medium">{t.columnAccount}</th>
                      <th className="px-3 py-3 font-medium">{t.columnRole}</th>
                      <th className="px-3 py-3 font-medium">{t.columnStatus}</th>
                      <th className="px-3 py-3 font-medium">{t.columnPermissions}</th>
                      <th className="px-3 py-3 font-medium">{t.columnPromoted}</th>
                      <th className="px-3 py-3 font-medium">{t.columnActions}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((user) => (
                      <tr key={user.id} className="border-b border-neutral-100 align-middle dark:border-neutral-800/60">
                        <td className="px-3 py-3">
                          <p className="font-medium">{user.name}</p>
                          <p className="text-xs text-neutral-500">{user.email}</p>
                          <p className="font-mono text-[11px] text-neutral-400">{user.id.slice(0, 8)}…</p>
                        </td>
                        <td className="px-3 py-3">{roleBadge(user.role)}</td>
                        <td className="px-3 py-3"><div className="flex flex-wrap gap-1.5">{statusBadges(user)}</div></td>
                        <td className="px-3 py-3 text-xs text-neutral-600 dark:text-neutral-300">
                          {user.role === "admin"
                            ? (user.admin && user.admin.permissions.length > 0
                                ? t.permissionCount(user.admin.permissions.length)
                                : t.noPermissions)
                            : "—"}
                        </td>
                        <td className="px-3 py-3 text-xs text-neutral-600 dark:text-neutral-300">
                          {user.role === "admin" && user.admin?.grantedAt
                            ? <>
                                <p>{formatDateTime(user.admin.grantedAt, locale)}</p>
                                {user.admin.grantedBy && <p className="text-neutral-400">{t.promotedBy} {user.admin.grantedBy.slice(0, 8)}…</p>}
                              </>
                            : "—"}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex flex-wrap gap-2">
                            {user.role === "customer" && (
                              <button
                                onClick={() => setPromoteTarget(user)}
                                disabled={!user.emailVerified || isActiveBanned(user)}
                                title={!user.emailVerified ? t.promoteDisabledUnverified : isActiveBanned(user) ? t.promoteDisabledSuspended : t.promote}
                                className="rounded-lg bg-neutral-950 px-3 py-1.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40 dark:bg-white dark:text-neutral-950"
                              >
                                {t.promote}
                              </button>
                            )}
                            {user.role === "admin" && (
                              <>
                                <button onClick={() => openPermissions(user)} className="rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-medium dark:border-neutral-700">{t.permissions}</button>
                                <button onClick={() => void openHistory(user)} className="rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-medium dark:border-neutral-700">{t.history}</button>
                                {isActiveBanned(user) ? (
                                  <button onClick={() => setUnsuspendTarget(user)} className="rounded-lg border border-emerald-300 px-3 py-1.5 text-xs font-medium text-emerald-800 dark:border-emerald-800 dark:text-emerald-200">{t.unsuspend}</button>
                                ) : (
                                  <button onClick={() => { setSuspendReason(""); setSuspendTarget(user); }} className="rounded-lg border border-amber-300 px-3 py-1.5 text-xs font-medium text-amber-800 dark:border-amber-800 dark:text-amber-200">{t.suspend}</button>
                                )}
                                <button onClick={() => setRevokeTarget(user)} className="rounded-lg border border-red-300 px-3 py-1.5 text-xs font-medium text-red-800 dark:border-red-800 dark:text-red-200">{t.revoke}</button>
                              </>
                            )}
                            {user.role === "owner" && (
                              <span className="text-xs text-neutral-400">{t.ownerProtected}</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}
        </div>
      </div>

      {/* Promote confirmation */}
      {promoteTarget && (
        <DialogShell title={t.promoteTitle} onClose={() => setPromoteTarget(null)}>
          <p className="text-sm leading-6 text-neutral-600 dark:text-neutral-300">{t.promoteText(promoteTarget.email)}</p>
          <DialogActions
            busy={busy}
            busyLabel={t.busy}
            confirmLabel={t.promoteConfirm}
            cancelLabel={t.cancelLabel}
            danger={false}
            onCancel={() => setPromoteTarget(null)}
            onConfirm={() =>
              void runAction(() => promoteCustomerToAdmin(promoteTarget.id), t.donePromoted, () => setPromoteTarget(null))
            }
          />
        </DialogShell>
      )}

      {/* Permission editor */}
      {permsTarget && (
        <DialogShell title={t.permissionsTitle} onClose={() => setPermsTarget(null)}>
          <p className="text-sm leading-6 text-neutral-600 dark:text-neutral-300">{t.permissionsText(permsTarget.email)}</p>
          <div className="mt-4 max-h-[50vh] space-y-4 overflow-y-auto pr-1">
            {permissionGroups.length === 0 && <p className="text-sm text-neutral-500">{t.noModules}</p>}
            {permissionGroups.map((group) => (
              <div key={group.module} className="rounded-2xl border border-neutral-200 p-4 dark:border-neutral-800">
                <p className="mb-3 text-sm font-semibold">
                  {MODULE_LABELS[group.module]?.[locale] ?? group.module}
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {group.permissions.map((permission: PanelPermissionDefinition) => (
                    <label key={permission.key} className="flex items-center gap-2.5 text-sm">
                      <input
                        type="checkbox"
                        checked={permsDraft.has(permission.key)}
                        onChange={() => toggleDraft(permission.key)}
                        className="size-4"
                      />
                      <span>
                        <span className="font-medium">{permission.action}</span>
                        <span className="ml-2 font-mono text-[11px] text-neutral-400">{permission.key}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <DialogActions
            busy={busy}
            busyLabel={t.busy}
            confirmLabel={t.savePermissions}
            cancelLabel={t.cancelLabel}
            danger={false}
            onCancel={() => setPermsTarget(null)}
            onConfirm={() => void savePermissions()}
          />
        </DialogShell>
      )}

      {/* Revoke confirmation */}
      {revokeTarget && (
        <DialogShell title={t.revokeTitle} onClose={() => setRevokeTarget(null)}>
          <p className="text-sm leading-6 text-neutral-600 dark:text-neutral-300">{t.revokeText(revokeTarget.email)}</p>
          <p className="mt-2 text-xs leading-5 text-neutral-500">{t.revokeIrreversible}</p>
          <DialogActions
            busy={busy}
            busyLabel={t.busy}
            confirmLabel={t.revokeConfirm}
            cancelLabel={t.cancelLabel}
            danger
            onCancel={() => setRevokeTarget(null)}
            onConfirm={() =>
              void runAction(() => revokeAdminAccess(revokeTarget.id), t.doneRevoked, () => setRevokeTarget(null))
            }
          />
        </DialogShell>
      )}

      {/* Suspend confirmation (with optional reason) */}
      {suspendTarget && (
        <DialogShell title={t.suspendTitle} onClose={() => setSuspendTarget(null)}>
          <p className="text-sm leading-6 text-neutral-600 dark:text-neutral-300">{t.suspendText(suspendTarget.email)}</p>
          <label className="mt-3 block text-sm">
            <span className="mb-1.5 block text-xs font-medium text-neutral-500">{t.suspendReason}</span>
            <input
              value={suspendReason}
              onChange={(event) => setSuspendReason(event.target.value)}
              maxLength={300}
              className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-neutral-500 dark:border-neutral-700 dark:bg-neutral-950"
            />
          </label>
          <DialogActions
            busy={busy}
            busyLabel={t.busy}
            confirmLabel={t.suspendConfirm}
            cancelLabel={t.cancelLabel}
            danger
            onCancel={() => setSuspendTarget(null)}
            onConfirm={() =>
              void runAction(
                () => suspendAdminAccess(suspendTarget.id, suspendReason.trim().length > 0 ? suspendReason.trim() : null),
                t.doneSuspended,
                () => setSuspendTarget(null),
              )
            }
          />
        </DialogShell>
      )}

      {/* Unsuspend confirmation */}
      {unsuspendTarget && (
        <DialogShell title={t.unsuspendTitle} onClose={() => setUnsuspendTarget(null)}>
          <p className="text-sm leading-6 text-neutral-600 dark:text-neutral-300">{t.unsuspendText(unsuspendTarget.email)}</p>
          <DialogActions
            busy={busy}
            busyLabel={t.busy}
            confirmLabel={t.unsuspendConfirm}
            cancelLabel={t.cancelLabel}
            danger={false}
            onCancel={() => setUnsuspendTarget(null)}
            onConfirm={() =>
              void runAction(() => unsuspendAdminAccess(unsuspendTarget.id), t.doneUnsuspended, () => setUnsuspendTarget(null))
            }
          />
        </DialogShell>
      )}

      {/* Activity history */}
      {historyTarget && (
        <DialogShell title={t.historyTitle} onClose={() => setHistoryTarget(null)}>
          <p className="text-sm text-neutral-500">{historyTarget.name} · {historyTarget.email}</p>
          <div className="mt-4 max-h-[50vh] space-y-2 overflow-y-auto pr-1">
            {historyLoading && <p className="text-sm text-neutral-500">{t.loading}</p>}
            {!historyLoading && historyEntries !== null && historyEntries.length === 0 && (
              <p className="text-sm text-neutral-500">{t.historyEmpty}</p>
            )}
            {!historyLoading &&
              historyEntries?.map((entry) => (
                <div key={entry.id} className="rounded-2xl border border-neutral-200 p-4 text-sm dark:border-neutral-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{ACTION_LABELS[entry.action]?.[locale] ?? entry.action}</span>
                    <span className="text-xs text-neutral-400">{formatDateTime(entry.createdAt, locale)}</span>
                  </div>
                  <p className="mt-1.5 text-xs text-neutral-500">{describeAudit(entry, locale)}</p>
                </div>
              ))}
          </div>
          <div className="mt-5 flex justify-end">
            <button onClick={() => setHistoryTarget(null)} className="rounded-xl border border-neutral-200 px-4 py-2.5 text-sm font-medium dark:border-neutral-700">
              {t.historyClose}
            </button>
          </div>
        </DialogShell>
      )}
    </div>
  );
}

function DialogShell({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/50 p-4" onClick={onClose} role="presentation">
      <div
        className="w-full max-w-xl rounded-3xl border border-neutral-200 bg-white p-6 dark:border-neutral-800 dark:bg-neutral-900"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <h3 className="text-lg font-semibold">{title}</h3>
          <button onClick={onClose} aria-label="close" className="rounded-lg px-2 py-1 text-sm text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function DialogActions({
  busy,
  busyLabel,
  confirmLabel,
  cancelLabel,
  danger,
  onCancel,
  onConfirm,
}: {
  busy: boolean;
  busyLabel: string;
  confirmLabel: string;
  cancelLabel: string;
  danger: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="mt-5 flex flex-wrap justify-end gap-3">
      <button onClick={onCancel} disabled={busy} className="rounded-xl border border-neutral-200 px-4 py-2.5 text-sm font-medium disabled:opacity-50 dark:border-neutral-700">
        {cancelLabel}
      </button>
      <button
        onClick={onConfirm}
        disabled={busy}
        className={`rounded-xl px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 ${
          danger ? "bg-red-700 hover:bg-red-800" : "bg-neutral-950 hover:bg-neutral-800 dark:bg-white dark:text-neutral-950"
        }`}
      >
        {busy ? busyLabel : confirmLabel}
      </button>
    </div>
  );
}

/** Compact audit trail list, shared by the workspace's audit section. */
export function AdminAuditTrail({ locale }: { locale: Locale }) {
  const t = locale === "bn" ? bn : en;
  const [entries, setEntries] = useState<AdminAuditRecord[] | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [actionFilter, setActionFilter] = useState("");
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const items = await listAdminAuditLogs({
          action: actionFilter || undefined,
          limit: 100,
        });
        if (!cancelled) {
          setEntries(items);
          setState("ready");
        }
      } catch {
        if (!cancelled) setState("error");
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [actionFilter, reloadToken]);

  const auditActions = useMemo(
    () => Object.keys(ACTION_LABELS),
    [],
  );

  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs tracking-[.2em] text-neutral-500">AUDIT LOG</p>
        <h2 className="mt-2 text-2xl font-semibold">{locale === "bn" ? "অডিট ট্রেইল" : "Audit trail"}</h2>
        <p className="mt-2 max-w-2xl text-sm text-neutral-500">
          {locale === "bn"
            ? "প্রতিটি রোল ও পারমিশন পরিবর্তনের অপরিবর্তনীয় রেকর্ড।"
            : "The immutable record of every role and permission change."}
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setActionFilter("")}
          className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${actionFilter === "" ? "bg-neutral-950 text-white dark:bg-white dark:text-neutral-950" : "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300"}`}
        >
          {t.filterAll}
        </button>
        {auditActions.map((action) => (
          <button
            key={action}
            onClick={() => setActionFilter(action)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${actionFilter === action ? "bg-neutral-950 text-white dark:bg-white dark:text-neutral-950" : "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300"}`}
          >
            {ACTION_LABELS[action]?.[locale] ?? action}
          </button>
        ))}
        <button
          onClick={() => setReloadToken((token) => token + 1)}
          className="ml-auto rounded-xl border border-neutral-200 px-3.5 py-1.5 text-xs font-medium dark:border-neutral-700"
        >
          {locale === "bn" ? "রিফ্রেশ" : "Refresh"}
        </button>
      </div>

      {state === "loading" && <p className="py-6 text-center text-sm text-neutral-500">{t.loading}</p>}
      {state === "error" && <p className="py-6 text-center text-sm text-red-700 dark:text-red-300">{t.loadFailed}</p>}
      {state === "ready" && entries !== null && (
        entries.length === 0 ? (
          <p className="py-6 text-center text-sm text-neutral-500">{t.historyEmpty}</p>
        ) : (
          <div className="space-y-2">
            {entries.map((entry) => (
              <div key={entry.id} className="rounded-2xl border border-neutral-200 bg-white p-4 text-sm dark:border-neutral-800 dark:bg-neutral-900/60">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{ACTION_LABELS[entry.action]?.[locale] ?? entry.action}</span>
                  <span className="text-xs text-neutral-400">{formatDateTime(entry.createdAt, locale)}</span>
                </div>
                <p className="mt-1.5 text-xs text-neutral-500">{describeAudit(entry, locale)}</p>
              </div>
            ))}
          </div>
        )
      )}
    </div>
  );
}
