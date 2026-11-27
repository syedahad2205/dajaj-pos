/**
 * Staff management: Admins, and staff members with a custom role
 * (services/roleService.ts).
 * Server-only: uses Firebase Admin to look up / create sign-in accounts, then
 * grants a role by writing admins/{uid} or managers/{uid}. Called by
 * app/api/staff/* (used by both the web Settings page and the app).
 */
import { getAdminAuth, getAdminFirestore } from "@/lib/firebaseAdmin";
import type { StaffRole } from "@/shared/roles";
import type { StaffMember } from "@/shared/staff";
import { MANAGER_ROLE_ID } from "@/shared/features";
import { listRoles, roleExists } from "@/services/roleService";

const COLLECTION: Record<StaffRole, string> = { admin: "admins", manager: "managers" };

export async function listStaff(): Promise<StaffMember[]> {
  const db = getAdminFirestore();
  const [admins, managers, roles] = await Promise.all([db.collection("admins").get(), db.collection("managers").get(), listRoles()]);
  const roleName = new Map(roles.map((r) => [r.id, r.name]));
  const rows: StaffMember[] = [];
  for (const d of admins.docs) {
    const x = d.data() as { name?: string; fullName?: string; email?: string };
    rows.push({ uid: d.id, name: x.name ?? x.fullName ?? "", email: x.email ?? "", role: "admin", active: true });
  }
  for (const d of managers.docs) {
    if (rows.some((r) => r.uid === d.id)) continue; // an Admin is never also listed as Manager
    const x = d.data() as { name?: string; email?: string; active?: boolean; roleId?: string };
    const roleId = x.roleId ?? MANAGER_ROLE_ID;
    rows.push({ uid: d.id, name: x.name ?? "", email: x.email ?? "", role: "manager", roleId, roleName: roleName.get(roleId) ?? "No role", active: x.active !== false });
  }
  return rows.sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : a.role === "admin" ? -1 : 1));
}

/**
 * Give someone access. Uses their existing sign-in account if the email has
 * one; otherwise creates it with the password the Admin typed.
 */
export async function addStaff(
  input: { email: string; name: string; role: StaffRole; roleId?: string; password?: string },
  by: { uid: string; email: string | null },
): Promise<StaffMember> {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error("Enter a valid email.");
  if (!name) throw new Error("Enter a name.");
  const roleId = input.role === "manager" ? input.roleId || MANAGER_ROLE_ID : undefined;
  if (roleId && !(await roleExists(roleId))) throw new Error("Pick a role that exists.");
  const auth = getAdminAuth();
  let uid: string;
  try {
    uid = (await auth.getUserByEmail(email)).uid;
  } catch {
    if (!input.password || input.password.length < 6) throw new Error("New account: set a password of at least 6 characters.");
    uid = (await auth.createUser({ email, password: input.password, displayName: name })).uid;
  }
  const db = getAdminFirestore();
  const now = new Date();
  // One role per person: granting one removes the other.
  const other: StaffRole = input.role === "admin" ? "manager" : "admin";
  if (other === "admin") await assertNotLastAdmin(uid);
  await db.collection(COLLECTION[other]).doc(uid).delete();
  await db.collection(COLLECTION[input.role]).doc(uid).set(
    { name, email, ...(roleId ? { active: true, roleId } : {}), createdAt: now, createdBy: by.email ?? by.uid },
    { merge: true },
  );
  return { uid, name, email, role: input.role, roleId, active: true };
}

/** Move a staff member to another role. */
export async function setStaffRole(uid: string, roleId: string): Promise<void> {
  const ref = getAdminFirestore().collection("managers").doc(uid);
  if (!(await ref.get()).exists) throw new Error("Only staff have a role (Admins have everything).");
  if (!(await roleExists(roleId))) throw new Error("Pick a role that exists.");
  await ref.set({ roleId, updatedAt: new Date() }, { merge: true });
}

/** Turn a staff member's access off/on without deleting them. */
export async function setManagerActive(uid: string, active: boolean): Promise<void> {
  const ref = getAdminFirestore().collection("managers").doc(uid);
  if (!(await ref.get()).exists) throw new Error("Not a staff member.");
  await ref.set({ active, updatedAt: new Date() }, { merge: true });
}

/** Remove someone's role (their sign-in account stays, with no access). */
export async function removeStaff(uid: string, by: { uid: string }): Promise<void> {
  if (uid === by.uid) throw new Error("You can't remove your own access.");
  await assertNotLastAdmin(uid);
  const db = getAdminFirestore();
  await Promise.all([db.collection("admins").doc(uid).delete(), db.collection("managers").doc(uid).delete()]);
}

async function assertNotLastAdmin(uid: string): Promise<void> {
  const db = getAdminFirestore();
  if (!(await db.collection("admins").doc(uid).get()).exists) return;
  if ((await db.collection("admins").count().get()).data().count <= 1) throw new Error("There must always be at least one Admin.");
}
