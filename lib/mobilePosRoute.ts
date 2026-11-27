import { NextResponse } from "next/server";
import type { Firestore } from "firebase/firestore";
import { financeErrorResponse } from "@/lib/financeApiError";
import { extractBearerToken, getFinanceUserFirestoreClient } from "@/lib/mobileFinanceAuth";
import { POS_ROLES, verifyMobileStaffRequest, type MobileStaffRole } from "@/lib/mobileStaffAuth";

/**
 * Shared wrapper for /api/mobile/v1/pos/* routes: verifies the caller is
 * Admin / Manager / active POS staff, builds a Firestore client as that
 * caller (so Firestore rules still apply), runs the handler, cleans up.
 */
export async function withMobilePos<T>(
  request: Request,
  handler: (ctx: { firestore: Firestore; uid: string; role: MobileStaffRole; who: string }) => Promise<T>,
): Promise<NextResponse> {
  try {
    const verified = await verifyMobileStaffRequest(request, POS_ROLES);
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
