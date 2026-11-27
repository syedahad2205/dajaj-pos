import { NextResponse } from "next/server";
import { getAdminAuth } from "@/lib/firebaseAdmin";
import { STAFF_ROLES } from "@/shared/roles";
import { extractBearerToken, resolveFinanceIdentity, type MobileFinanceRole } from "@/lib/mobileFinanceAuth";

/**
 * Identity for the Dajaj staff app as a whole (POS + Daily Closing).
 * Finance routes use verifyFinanceAccessRequest; POS
 * routes and whoami use verifyMobileStaffRequest with the roles they allow.
 *
 *   admin   — everything (incl. the admin area of the app)
 *   manager — POS, Bills, Daily Closing
 * These are the only two staff roles.
 */
export type MobileStaffRole = MobileFinanceRole;

export const POS_ROLES: MobileStaffRole[] = [...STAFF_ROLES];
export const ALL_STAFF_ROLES: MobileStaffRole[] = [...STAFF_ROLES];
export const ADMIN_ONLY: MobileStaffRole[] = ["admin"];

export type StaffVerifyResult =
  | { ok: true; uid: string; fullName: string; role: MobileStaffRole; email: string | null }
  | { ok: false; response: NextResponse };

/** Admin or store Manager — the only staff roles. */
export async function resolveStaffIdentity(uid: string): Promise<{ role: MobileStaffRole; fullName: string } | null> {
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
    return { ok: true, uid: decoded.uid, fullName: identity.fullName, role: identity.role, email: decoded.email ?? null };
  } catch {
    return deny(403, "Forbidden: Could not verify staff access.");
  }
}
