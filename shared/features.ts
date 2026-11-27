/**
 * Every feature a staff role can be given, and the two kinds of access:
 *   read  — open the page and see its data
 *   write — add, change or delete
 * A role can have either, both, or neither for each feature.
 *
 * Admin is not a role here: an Admin always has everything, and only an Admin
 * can manage roles and staff (that area is never assignable).
 *
 * Who reads this:
 *   - web page guards (lib/useFeatureAccess.ts) and the Admin dashboard cards
 *   - the app's tabs and Admin hub (mobile/src/core/auth/permissions.ts)
 *   - server routes that use Firebase Admin (lib/staffPermissions.ts)
 *   - Firestore rules mirror the same keys (firestore.rules → can()).
 */

export type Access = "read" | "write";

export type FeatureGroup = "Store" | "Finance" | "Finance settings" | "Delivery platforms";

export const FEATURE_GROUPS: readonly FeatureGroup[] = ["Store", "Finance", "Finance settings", "Delivery platforms"];

export interface FeatureDef {
  key: FeatureKey;
  label: string;
  group: FeatureGroup;
  /** Which kinds of access make sense for this feature (reports are view-only). */
  modes: readonly Access[];
  /** What each kind of access lets someone do — shown in the role editor. */
  read?: string;
  write?: string;
}

export const FEATURES = [
  // Store
  { key: "pos", label: "POS", group: "Store", modes: ["read", "write"], read: "See the menu and open orders", write: "Take orders and make bills" },
  { key: "bills", label: "Bills", group: "Store", modes: ["read", "write"], read: "See bills and share them", write: "Reopen or void a bill" },
  { key: "dailyClosing", label: "Daily Closing", group: "Store", modes: ["read", "write"], read: "See closings and history", write: "Fill and save the day's closing" },
  { key: "sales", label: "Sales report", group: "Store", modes: ["read"], read: "Sales by day, item and payment mode" },
  { key: "menu", label: "Menu builder", group: "Store", modes: ["read", "write"], read: "See items and prices", write: "Change items, prices, availability" },
  { key: "stock", label: "Stock control", group: "Store", modes: ["read", "write"], read: "See what's out of stock", write: "Mark items in or out of stock" },
  { key: "feedback", label: "Customer feedback", group: "Store", modes: ["read", "write"], read: "Read feedback", write: "Mark reviewed or delete" },

  // Finance
  { key: "financeDashboard", label: "Finance dashboard", group: "Finance", modes: ["read"], read: "Cash, bank, sales and expenses" },
  { key: "transactions", label: "Transactions", group: "Finance", modes: ["read", "write"], read: "See every entry", write: "Add or void entries" },
  { key: "quickEntry", label: "Quick entry", group: "Finance", modes: ["write"], write: "Log expenses and income, also from a photo (AI)" },
  { key: "quickEntryActivity", label: "Quick entry activity", group: "Finance", modes: ["read"], read: "What was entered, by whom" },
  { key: "accounts", label: "Accounts & passbook", group: "Finance", modes: ["read", "write"], read: "Balances and statements", write: "Add or edit accounts" },
  { key: "reports", label: "Reports (P&L)", group: "Finance", modes: ["read"], read: "Profit and loss by period" },
  { key: "categories", label: "Categories", group: "Finance", modes: ["read", "write"], read: "See categories", write: "Add or edit categories" },
  { key: "vendors", label: "Vendors", group: "Finance", modes: ["read", "write"], read: "See vendors and dues", write: "Add or edit vendors" },
  { key: "ownerWithdrawals", label: "Owner withdrawals", group: "Finance", modes: ["read", "write"], read: "See withdrawals", write: "Record a withdrawal" },
  { key: "aiAssistant", label: "AI assistant", group: "Finance", modes: ["read"], read: "Ask questions about the numbers" },

  // Finance settings
  { key: "defaults", label: "Defaults", group: "Finance settings", modes: ["read", "write"], read: "See default accounts", write: "Change defaults" },
  { key: "locks", label: "Locks", group: "Finance settings", modes: ["read", "write"], read: "See locked periods", write: "Lock or unlock periods" },
  { key: "pigmi", label: "Pigmi", group: "Finance settings", modes: ["read", "write"], read: "See Pigmi settings", write: "Change Pigmi settings" },
  { key: "quickEntryRules", label: "Quick entry rules", group: "Finance settings", modes: ["read", "write"], read: "See rules", write: "Add or change rules" },
  { key: "auditLog", label: "Audit log", group: "Finance settings", modes: ["read"], read: "Every change, who and when" },
  { key: "backup", label: "Backup (website)", group: "Finance settings", modes: ["read", "write"], read: "Download a backup", write: "Restore from a backup" },

  // Delivery platforms
  { key: "zomato", label: "Zomato", group: "Delivery platforms", modes: ["read", "write"], read: "Reports and analytics", write: "Import reports, enter payouts" },
  { key: "swiggy", label: "Swiggy", group: "Delivery platforms", modes: ["read", "write"], read: "Reports and categories", write: "Import orders, enter payouts" },
] as const satisfies readonly (Omit<FeatureDef, "key"> & { key: string })[];

export type FeatureKey = (typeof FEATURES)[number]["key"];

export const FEATURE_KEYS: readonly FeatureKey[] = FEATURES.map((f) => f.key);

export const featureDef = (key: FeatureKey): FeatureDef => FEATURES.find((f) => f.key === key) as FeatureDef;

/**
 * What a role may do. Only features with some access are listed; a missing
 * key means no access. Stored as-is on staff_roles/{roleId}.perms so the
 * Firestore rules can check `perms[feature]` directly.
 */
export type Permissions = Partial<Record<FeatureKey, Access[]>>;

export interface StaffRoleDoc {
  id: string;
  name: string;
  description?: string;
  perms: Permissions;
  /** The ready-made Manager role (can be edited, not deleted). */
  preset?: boolean;
}

/** Every feature, every access — what an Admin has. */
export const ALL_PERMISSIONS: Permissions = Object.fromEntries(FEATURES.map((f) => [f.key, [...f.modes]])) as Permissions;

/** The ready-made Manager role: exactly what Managers had before custom roles. */
export const MANAGER_ROLE_ID = "manager";
export const MANAGER_PRESET: StaffRoleDoc = {
  id: MANAGER_ROLE_ID,
  name: "Manager",
  description: "Counter and day-end: POS, Bills, Daily Closing, Transactions",
  preset: true,
  perms: {
    pos: ["read", "write"],
    bills: ["read", "write"],
    dailyClosing: ["read", "write"],
    transactions: ["read", "write"],
  },
};

export function can(perms: Permissions | null | undefined, feature: FeatureKey, access: Access = "read"): boolean {
  return !!perms?.[feature]?.includes(access);
}

/** Read OR write — enough to show the feature at all. */
export function canSee(perms: Permissions | null | undefined, feature: FeatureKey): boolean {
  return (perms?.[feature]?.length ?? 0) > 0;
}

/**
 * Keep only valid features and the access kinds each feature supports, drop
 * empty entries. Run on every save so stored roles are always clean.
 */
export function cleanPermissions(input: unknown): Permissions {
  const out: Permissions = {};
  if (!input || typeof input !== "object") return out;
  for (const f of FEATURES) {
    const raw = (input as Record<string, unknown>)[f.key];
    if (!Array.isArray(raw)) continue;
    const modes = (f.modes as readonly Access[]).filter((m) => raw.includes(m));
    if (modes.length) out[f.key] = modes;
  }
  return out;
}

/** "3 view · 2 edit" style summary for role cards. */
export function summarize(perms: Permissions): { features: number; read: number; write: number } {
  let read = 0;
  let write = 0;
  for (const modes of Object.values(perms)) {
    if (modes?.includes("read")) read++;
    if (modes?.includes("write")) write++;
  }
  return { features: Object.keys(perms).length, read, write };
}
