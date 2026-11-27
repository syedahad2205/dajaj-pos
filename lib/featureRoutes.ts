/**
 * Which feature each website page belongs to. Page guards (useRequireAuth)
 * use this to decide if a staff member may open a page, and whether it is
 * view-only for them. The longest matching path wins.
 *
 * A page with no entry is Admin-only (staff & roles, retired pages).
 */
import { canSee, type FeatureKey, type Permissions } from "@/shared/features";

type RouteRule = { path: string; feature?: FeatureKey; anyOf?: FeatureKey[]; exact?: boolean };

const RULES: RouteRule[] = [
  { path: "/pos", feature: "pos" },
  { path: "/bills", feature: "bills" },
  { path: "/stock-control", feature: "stock" },

  { path: "/admin", exact: true, anyOf: [] }, // dashboard: anyone with any feature
  { path: "/admin/sales", feature: "sales" },
  { path: "/admin/menu-builder", feature: "menu" },
  { path: "/admin/feedback", feature: "feedback" },
  { path: "/admin/zomato", feature: "zomato" },
  { path: "/admin/swiggy", feature: "swiggy" },

  { path: "/admin/finance", exact: true, feature: "financeDashboard" },
  { path: "/admin/finance/closing", feature: "dailyClosing" },
  { path: "/admin/finance/transactions", feature: "transactions" },
  { path: "/admin/finance/quick-entry", feature: "quickEntry" },
  { path: "/admin/finance/quick-entry/activity", feature: "quickEntryActivity" },
  { path: "/admin/finance/quick-entry/passbook", feature: "accounts" },
  { path: "/admin/finance/accounts", feature: "accounts" },
  { path: "/admin/finance/reports", feature: "reports" },
  { path: "/admin/finance/categories", feature: "categories" },
  { path: "/admin/finance/vendors", feature: "vendors" },
  { path: "/admin/finance/owner-withdrawals", feature: "ownerWithdrawals" },
  { path: "/admin/finance/ai-chat", feature: "aiAssistant" },
  { path: "/admin/finance/settings", exact: true, anyOf: ["defaults", "locks", "pigmi", "quickEntryRules", "auditLog", "backup"] },
  { path: "/admin/finance/settings/defaults", feature: "defaults" },
  { path: "/admin/finance/settings/locks", feature: "locks" },
  { path: "/admin/finance/settings/pigmi", feature: "pigmi" },
  { path: "/admin/finance/settings/quick-entry-rules", feature: "quickEntryRules" },
  { path: "/admin/finance/settings/audit-log", feature: "auditLog" },
  { path: "/admin/finance/settings/backup", feature: "backup" },
];

function ruleFor(pathname: string): RouteRule | null {
  let best: RouteRule | null = null;
  for (const r of RULES) {
    const hit = r.exact ? pathname === r.path : pathname === r.path || pathname.startsWith(`${r.path}/`);
    if (hit && (!best || r.path.length > best.path.length)) best = r;
  }
  return best;
}

/** The feature a page belongs to (null = Admin-only or several features). */
export function featureForPath(pathname: string): FeatureKey | null {
  return ruleFor(pathname)?.feature ?? null;
}

/** May a staff member with these permissions open this page? */
export function staffMayOpen(pathname: string, perms: Permissions): boolean {
  const rule = ruleFor(pathname);
  if (!rule) return false;
  if (rule.feature) return canSee(perms, rule.feature);
  if (rule.anyOf && rule.anyOf.length === 0) return Object.keys(perms).length > 0;
  return (rule.anyOf ?? []).some((f) => canSee(perms, f));
}

/** Where a staff member lands: the first page their role opens. */
const HOME_ORDER: Array<[FeatureKey, string]> = [
  ["pos", "/pos"],
  ["dailyClosing", "/admin/finance/closing"],
  ["bills", "/bills"],
  ["transactions", "/admin/finance/transactions"],
  ["financeDashboard", "/admin/finance"],
];

export function staffHome(perms: Permissions): string {
  for (const [f, path] of HOME_ORDER) if (canSee(perms, f)) return path;
  return Object.keys(perms).length ? "/admin" : "/admin/login";
}
