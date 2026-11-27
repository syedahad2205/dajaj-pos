"use client";

/**
 * Finance tab bar. Shows only the pages the signed-in person's role opens
 * (lib/featureRoutes.ts), plus POS and Bills for staff who have them. On a
 * page the role can only view, a short "View only" note is shown under the
 * tabs. The `role` prop is kept for older callers and is not needed.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { onAuthStateChanged } from "firebase/auth";
import { auth, type UserRole } from "@/lib/firebase";
import { loadStaffAccess, type WebStaffAccess } from "@/lib/staffAccess";
import { featureForPath, staffMayOpen } from "@/lib/featureRoutes";
import { can } from "@/shared/features";

const TABS = [
  { href: "/admin/finance", label: "Dashboard" },
  { href: "/admin/finance/closing", label: "⭐ Daily Closing" },
  { href: "/admin/finance/quick-entry", label: "Quick Entry" },
  { href: "/admin/finance/transactions", label: "Transactions" },
  { href: "/admin/finance/quick-entry/passbook", label: "Passbook" },
  { href: "/admin/finance/reports", label: "Reports" },
  { href: "/admin/finance/owner-withdrawals", label: "Owner Withdrawals" },
  { href: "/admin/finance/quick-entry/activity", label: "Activity Log" },
  { href: "/admin/zomato", label: "Zomato" },
  { href: "/admin/swiggy", label: "Swiggy" },
  { href: "/admin/finance/settings", label: "Settings" },
  { href: "/admin/finance/ai-chat", label: "🤖 AI Assistant" },
  // Staff who also run the counter get quick links back.
  { href: "/pos", label: "POS", staffOnly: true },
  { href: "/bills", label: "Past Bills", staffOnly: true },
];

export default function FinanceNav(_props: { role?: UserRole | null } = {}) {
  const pathname = usePathname() ?? "";
  const [access, setAccess] = useState<WebStaffAccess | null>(null);

  useEffect(
    () =>
      onAuthStateChanged(auth, (user) => {
        if (user) void loadStaffAccess(user.uid).then(setAccess);
        else setAccess(null);
      }),
    [],
  );

  const isAdmin = access?.kind === "admin";
  const visibleTabs = TABS.filter((t) => (isAdmin ? !t.staffOnly : !!access && staffMayOpen(t.href, access.perms)));
  const feature = featureForPath(pathname);
  const viewOnly = !!access && !isAdmin && !!feature && !can(access.perms, feature, "write");

  return (
    <div className="space-y-2">
      <nav className="flex flex-wrap gap-1.5 sm:gap-2">
        {visibleTabs.map((tab) => {
          const active = tab.href === "/admin/finance" ? pathname === tab.href : pathname.startsWith(tab.href);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={`whitespace-nowrap rounded-2xl px-3 py-2 text-xs font-semibold transition sm:px-4 sm:py-2.5 sm:text-sm ${
                active ? "bg-slate-900 text-white" : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>
      {viewOnly ? (
        <p className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-800">
          View only — your role ({access?.roleName}) can see this page but not change it.
        </p>
      ) : null}
    </div>
  );
}
