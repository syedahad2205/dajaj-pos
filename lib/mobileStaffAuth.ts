import { NextResponse } from "next/server";
import { getAdminAuth } from "@/lib/firebaseAdmin";
import { STAFF_ROLES } from "@/shared/roles";
import { can, type Access, type FeatureKey, type Permissions } from "@/shared/features";
import { extractBearerToken, resolveFinanceIdentity, type MobileFinanceRole } from "@/lib/mobileFinanceAuth";

/**
 * Identity for the Dajaj staff app as a whole (POS + Daily Closing).
 * Finance routes use verifyFinanceAccessRequest; POS
 * routes and whoami use verifyMobileStaffRequest with the roles they allow.
 *
 *   admin   — everything (incl. managing roles and staff)
 *   manager — a staff member; what they can use comes from their custom role
 *             (perms, shared/features.ts). Routes check a feature with
 *             verifyStaffFeature / withMobileFeature.
 */
export type MobileStaffRole = MobileFinanceRole;

export const POS_ROLES: MobileStaffRole[] = [...STAFF_ROLES];
export const ALL_STAFF_ROLES: MobileStaffRole[] = [...STAFF_ROLES];
export const ADMIN_ONLY: MobileStaffRole[] = ["admin"];

export type StaffVerifyResult =
  | { ok: true; uid: string; fullName: string; role: MobileStaffRole; roleName: string; perms: Permissions; email: string | null }
  | { ok: false; response: NextResponse };

/** Admin, or a staff member and their role's permissions. */
export async function resolveStaffIdentity(uid: string) {
  return resolveFinanceIdentity(uid);
}

const deny = (status: number, message: string): StaffVerifyResult => ({
  ok: false,
  response: NextResponse.json({ success: false, message }, { status }),
});

export async function verifyMobileStaffRequest(request: Request, allowed: MobileStaffRole[]): Promise<StaffVerifyResult> {
  const idToken = extractBearerToken(request);
  if (!idToken) return deny(401, "Unauthorized: No Bearer token");

  let decoded: Awaited<ReturnType<ReturnType<typeof getAdminAuth>["verifyIdToken"]>>;
  try {
    decoded = await getAdminAuth().verifyIdToken(idToken);
  } catch {
    return deny(401, "Unauthorized: Token verification failed");
  }

  try {
    const identity = await resolveStaffIdentity(decoded.uid);
    if (!identity) return deny(403, "Forbidden: This account does not have staff access.");
    if (!allowed.includes(identity.role)) return deny(403, "Forbidden: Your role can't use this part of the app.");
    return { ok: true, uid: decoded.uid, fullName: identity.fullName, role: identity.role, roleName: identity.roleName, perms: identity.perms, email: decoded.email ?? null };
  } catch {
    return deny(403, "Forbidden: Could not verify staff access.");
  }
}

/** Any of these (feature, access) pairs is enough. */
export type FeatureNeed = ReadonlyArray<readonly [FeatureKey, Access]>;

/** Signed-in staff whose role allows at least one of `need`. */
export async function verifyStaffFeature(request: Request, need: FeatureNeed): Promise<StaffVerifyResult> {
  const verified = await verifyMobileStaffRequest(request, ALL_STAFF_ROLES);
  if (!verified.ok) return verified;
  if (!need.some(([f, a]) => can(verified.perms, f, a))) return deny(403, "Forbidden: Your role doesn't include this.");
  return verified;
}
