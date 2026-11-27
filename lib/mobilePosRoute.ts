import { NextResponse } from "next/server";
import type { Firestore } from "firebase/firestore";
import { financeErrorResponse } from "@/lib/financeApiError";
import { extractBearerToken, getFinanceUserFirestoreClient } from "@/lib/mobileFinanceAuth";
import { ADMIN_ONLY, POS_ROLES, verifyMobileStaffRequest, type MobileStaffRole } from "@/lib/mobileStaffAuth";

/**
 * Shared wrapper for /api/mobile/v1/* routes: verifies the caller's role
 * (Admin / Manager), builds a Firestore client as that
 * caller (so Firestore rules still apply), runs the handler, cleans up.
 */
type StaffHandler<T> = (ctx: { firestore: Firestore; uid: string; role: MobileStaffRole; who: string }) => Promise<T>;

/** POS routes: Admin or Manager. */
export function withMobilePos<T>(request: Request, handler: StaffHandler<T>): Promise<NextResponse> {
  return withMobileStaff(request, POS_ROLES, handler);
}

/** Admin-only app routes that should still go through Firestore rules as the caller. */
export function withMobileAdmin<T>(request: Request, handler: StaffHandler<T>): Promise<NextResponse> {
  return withMobileStaff(request, ADMIN_ONLY, handler);
}

async function withMobileStaff<T>(request: Request, roles: MobileStaffRole[], handler: StaffHandler<T>): Promise<NextResponse> {
  try {
    const verified = await verifyMobileStaffRequest(request, roles);
    if (!verified.ok) return verified.response;
    const { firestore, cleanup } = await getFinanceUserFirestoreClient(extractBearerToken(request)!);
    try {
      const data = await handler({ firestore, uid: verified.uid, role: verified.role, who: verified.email ?? verified.fullName });
      return NextResponse.json({ success: true, ...(data as object), serverTime: new Date().toISOString() });
    } finally {
      await cleanup();
    }
  } catch (error) {
    return financeErrorResponse(error, " [mobile pos]");
  }
}
