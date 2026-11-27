"use client";

/**
 * What the signed-in person may do on the website: Admin (everything) or a
 * staff member's role permissions. Read with the browser's Firebase session;
 * Firestore rules let staff read their own managers/{uid} and role doc.
 * The real security boundary is still the rules and server checks — this
 * only decides what the website shows.
 */
import { doc, getDoc } from "firebase/firestore";
import { firestore as db } from "@/lib/firebase";
import { ALL_PERMISSIONS, MANAGER_PRESET, MANAGER_ROLE_ID, cleanPermissions, type Permissions } from "@/shared/features";

export interface WebStaffAccess {
  kind: "admin" | "staff";
  roleName: string;
  perms: Permissions;
}

const cache = new Map<string, Promise<WebStaffAccess | null>>();

export function loadStaffAccess(uid: string): Promise<WebStaffAccess | null> {
  let p = cache.get(uid);
  if (!p) {
    p = resolve(uid).catch(() => null);
    cache.set(uid, p);
  }
  return p;
}

/** Forget cached access (e.g. after sign-out). */
export function clearStaffAccessCache() {
  cache.clear();
}

async function resolve(uid: string): Promise<WebStaffAccess | null> {
  const admin = await getDoc(doc(db, "admins", uid)).catch(() => null);
  if (admin?.exists()) return { kind: "admin", roleName: "Administrator", perms: ALL_PERMISSIONS };

  const member = await getDoc(doc(db, "managers", uid)).catch(() => null);
  if (!member?.exists()) return null;
  const m = member.data() as { active?: boolean; roleId?: string };
  if (m.active === false) return null;

  const roleId = m.roleId ?? MANAGER_ROLE_ID;
  const role = await getDoc(doc(db, "staff_roles", roleId)).catch(() => null);
  if (role?.exists()) {
    const r = role.data() as { name?: string; perms?: unknown };
    return { kind: "staff", roleName: r.name ?? "Staff", perms: cleanPermissions(r.perms) };
  }
  return roleId === MANAGER_ROLE_ID
    ? { kind: "staff", roleName: MANAGER_PRESET.name, perms: MANAGER_PRESET.perms }
    : { kind: "staff", roleName: "No role", perms: {} };
}
