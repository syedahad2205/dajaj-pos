/**
 * Custom staff roles (server-only, Firebase Admin).
 *
 *   staff_roles/{roleId}  { name, description, perms, preset?, updatedAt, updatedBy }
 *   managers/{uid}.roleId → which role a staff member has (missing = "manager")
 *   admins/{uid}          → Admin: every feature, always; manages roles + staff
 *
 * perms is the shared Permissions shape (shared/features.ts). Firestore rules
 * read the same documents (firestore.rules → can()), so what a role allows here
 * is exactly what the database allows.
 */
import { getAdminFirestore } from "@/lib/firebaseAdmin";
import {
  ALL_PERMISSIONS,
  MANAGER_PRESET,
  MANAGER_ROLE_ID,
  cleanPermissions,
  type Permissions,
  type StaffRoleDoc,
} from "@/shared/features";

const ROLES = "staff_roles";

function toRole(id: string, data: FirebaseFirestore.DocumentData | undefined): StaffRoleDoc {
  return {
    id,
    name: String(data?.name ?? id),
    description: data?.description ? String(data.description) : undefined,
    perms: cleanPermissions(data?.perms),
    preset: data?.preset === true || id === MANAGER_ROLE_ID,
  };
}

/** The Manager preset must always exist (staff without a roleId fall back to it). */
async function ensurePreset(): Promise<void> {
  const ref = getAdminFirestore().collection(ROLES).doc(MANAGER_ROLE_ID);
  if ((await ref.get()).exists) return;
  const { id: _id, ...doc } = MANAGER_PRESET;
  await ref.set({ ...doc, createdAt: new Date() });
}

export async function listRoles(): Promise<Array<StaffRoleDoc & { members: number }>> {
  await ensurePreset();
  const db = getAdminFirestore();
  const [roles, managers] = await Promise.all([db.collection(ROLES).get(), db.collection("managers").get()]);
  const counts = new Map<string, number>();
  for (const m of managers.docs) {
    const roleId = String(m.data().roleId ?? MANAGER_ROLE_ID);
    counts.set(roleId, (counts.get(roleId) ?? 0) + 1);
  }
  return roles.docs
    .map((d) => ({ ...toRole(d.id, d.data()), members: counts.get(d.id) ?? 0 }))
    .sort((a, b) => (a.preset === b.preset ? a.name.localeCompare(b.name) : a.preset ? -1 : 1));
}

export async function saveRole(
  input: { id?: string; name: string; description?: string; perms: unknown },
  by: { uid: string; email: string | null },
): Promise<StaffRoleDoc> {
  const name = String(input.name ?? "").trim();
  if (!name) throw new Error("Give the role a name.");
  if (name.length > 40) throw new Error("Keep the role name under 40 characters.");
  const db = getAdminFirestore();
  const all = await db.collection(ROLES).get();
  if (all.docs.some((d) => d.id !== input.id && String(d.data().name ?? "").toLowerCase() === name.toLowerCase())) {
    throw new Error(`A role called "${name}" already exists.`);
  }
  const ref = input.id ? db.collection(ROLES).doc(input.id) : db.collection(ROLES).doc();
  if (input.id && !(await ref.get()).exists) throw new Error("That role no longer exists.");
  const perms = cleanPermissions(input.perms);
  await ref.set(
    {
      name,
      description: String(input.description ?? "").trim(),
      perms,
      ...(ref.id === MANAGER_ROLE_ID ? { preset: true } : {}),
      updatedAt: new Date(),
      updatedBy: by.email ?? by.uid,
      ...(input.id ? {} : { createdAt: new Date() }),
    },
    { merge: true },
  );
  return toRole(ref.id, (await ref.get()).data());
}

export async function deleteRole(id: string): Promise<void> {
  if (id === MANAGER_ROLE_ID) throw new Error("The Manager role can be edited but not deleted.");
  const db = getAdminFirestore();
  const inUse = await db.collection("managers").where("roleId", "==", id).limit(1).get();
  if (!inUse.empty) throw new Error("Move the people in this role to another role first.");
  await db.collection(ROLES).doc(id).delete();
}

export async function roleExists(id: string): Promise<boolean> {
  if (id === MANAGER_ROLE_ID) return true;
  return (await getAdminFirestore().collection(ROLES).doc(id).get()).exists;
}

/** What someone signed in may do: Admin (everything) or a staff member's role. */
export interface StaffAccess {
  kind: "admin" | "staff";
  fullName: string;
  roleId: string | null;
  roleName: string;
  perms: Permissions;
}

export async function getStaffAccess(uid: string): Promise<StaffAccess | null> {
  const db = getAdminFirestore();
  const admin = await db.collection("admins").doc(uid).get();
  if (admin.exists) {
    const d = admin.data() as { name?: string; fullName?: string } | undefined;
    return { kind: "admin", fullName: d?.name ?? d?.fullName ?? "Admin", roleId: null, roleName: "Administrator", perms: ALL_PERMISSIONS };
  }
  const member = await db.collection("managers").doc(uid).get();
  if (!member.exists) return null;
  const m = member.data() as { name?: string; fullName?: string; active?: boolean; roleId?: string } | undefined;
  if (m?.active === false) return null;
  const roleId = m?.roleId ?? MANAGER_ROLE_ID;
  const roleSnap = await db.collection(ROLES).doc(roleId).get();
  // A deleted/missing role gives no access, except the Manager preset (which
  // falls back to its built-in definition until an Admin first opens Roles).
  const role = roleSnap.exists ? toRole(roleId, roleSnap.data()) : roleId === MANAGER_ROLE_ID ? MANAGER_PRESET : null;
  return {
    kind: "staff",
    fullName: m?.name ?? m?.fullName ?? "Staff",
    roleId,
    roleName: role?.name ?? "No role",
    perms: role?.perms ?? {},
  };
}
