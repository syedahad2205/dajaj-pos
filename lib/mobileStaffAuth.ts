import { NextResponse } from "next/server";
import { getAdminAuth, getAdminFirestore } from "@/lib/firebaseAdmin";
import { extractBearerToken, resolveFinanceIdentity, type MobileFinanceRole } from "@/lib/mobileFinanceAuth";

/**
 * Identity for the Dajaj staff app as a whole (POS + Daily Closing).
 * Finance routes keep using verifyFinanceAccessRequest (no "pos"); POS
 * routes and whoami use verifyMobileStaffRequest with the roles they allow.
 *
 *   admin          — everything
 *   manager        — Daily Closing + POS
 *   financeManager — Daily Closing only
 *   pos            — POS only (active pos_staff/{email})
 */
export type MobileStaffRole = MobileFinanceRole | "pos";

export const POS_ROLES: MobileStaffRole[] = ["admin", "manager", "pos"];
export const ALL_STAFF_ROLES: MobileStaffRole[] = ["admin", "manager", "financeManager", "pos"];

export type StaffVerifyResult =
  | { ok: true; uid: string; fullName: string; role: MobileStaffRole; email: string | null }
  | { ok: false; response: NextResponse };

/** Finance identity first (admin / financeManager / manager), else an active POS staff record by email. */
export async function resolveStaffIdentity(uid: string, email: string | null): Promise<{ role: MobileStaffRole; fullName: string } | null> {
  const finance = await resolveFinanceIdentity(uid);
  if (finance) return finance;
  if (!email) return null;
  const snap = await getAdminFirestore().collection("pos_staff").doc(email.toLowerCase().trim()).get();
  const data = snap.data() as { status?: string; name?: string } | undefined;
  if (snap.exists && data?.status === "active") return { role: "pos", fullName: data.name ?? "POS Staff" };
  return null;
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
    const identity = await resolveStaffIdentity(decoded.uid, decoded.email ?? null);
    if (!identity) return deny(403, "Forbidden: This account does not have staff access.");
    if (!allowed.includes(identity.role)) return deny(403, "Forbidden: Your role can't use this part of the app.");
    return { ok: true, uid: decoded.uid, fullName: identity.fullName, role: identity.role, email: decoded.email ?? null };
  } catch {
    return deny(403, "Forbidden: Could not verify staff access.");
  }
}
