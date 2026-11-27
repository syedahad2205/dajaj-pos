"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { hasAdminBypassSession } from "@/lib/devAuth";
import { auth } from "@/lib/firebase";
import { loadStaffAccess } from "@/lib/staffAccess";
import { featureForPath, staffHome, staffMayOpen } from "@/lib/featureRoutes";
import { ALL_PERMISSIONS, can, type Permissions } from "@/shared/features";
import type { AccessLevel, UserRole } from "@/lib/firebase";

/**
 * Page guard for staff pages (Admin, Finance, POS).
 *
 * Who may open a page: an Admin always; a staff member if their role gives
 * read or write on the page's feature (lib/featureRoutes.ts). Anyone else is
 * signed out and sent to the login page; staff on a page their role doesn't
 * include are sent to their own first page.
 *
 * Returns:
 *   allowed   — may open this page
 *   canWrite  — may change things here (false = view-only; pages can hide buttons)
 *   perms     — the full permissions (for menus / cards)
 *   role      — "admin" or "manager" (staff)
 *
 * The security boundary is still Firestore rules + server checks; this only
 * decides what the website shows. Access is cached per tab session.
 */
export function useRequireAuth(requiredRole?: AccessLevel, _options: { allowManager?: boolean } = {}) {
  const router = useRouter();
  const pathname = usePathname() ?? "";
  const [authenticated, setAuthenticated] = useState(false);
  const [role, setRole] = useState<UserRole | null>(null);
  const [perms, setPerms] = useState<Permissions>({});
  const [roleName, setRoleName] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if ((requiredRole === "admin" || requiredRole === "pos") && hasAdminBypassSession()) {
      setAuthenticated(true);
      setRole("admin");
      setPerms(ALL_PERMISSIONS);
      setLoading(false);
      return;
    }

    const loginPath = requiredRole === "pos" ? "/pos/login" : requiredRole ? "/admin/login" : "/login";

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setAuthenticated(false);
        setRole(null);
        const next = pathname && requiredRole !== "pos" ? `?next=${encodeURIComponent(pathname)}` : "";
        router.push(`${loginPath}${next}`);
        setLoading(false);
        return;
      }

      const access = await loadStaffAccess(user.uid);
      if (!access) {
        // Not an Admin or active staff member.
        setAuthenticated(false);
        setRole(null);
        await signOut(auth);
        router.push(loginPath);
        setLoading(false);
        return;
      }

      if (access.kind === "staff" && !staffMayOpen(pathname, access.perms)) {
        setAuthenticated(false);
        setRole(null);
        const home = staffHome(access.perms);
        if (home === "/admin/login") await signOut(auth);
        router.replace(home);
        setLoading(false);
        return;
      }

      setAuthenticated(true);
      setRole(access.kind === "admin" ? "admin" : "manager");
      setPerms(access.perms);
      setRoleName(access.roleName);
      setLoading(false);
    });

    return () => unsubscribe();
  }, [pathname, requiredRole, router]);

  const feature = featureForPath(pathname);
  const isAdmin = role === "admin";
  const allowed = authenticated && (isAdmin || staffMayOpen(pathname, perms));
  const canWrite = authenticated && (isAdmin || (!!feature && can(perms, feature, "write")));

  return { authenticated, loading, role, allowed, canWrite, perms, roleName, isAdmin };
}
