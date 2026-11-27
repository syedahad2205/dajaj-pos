import { NextResponse } from "next/server";
import type { Firestore } from "firebase/firestore";
import { financeErrorResponse } from "@/lib/financeApiError";
import { extractBearerToken, getFinanceUserFirestoreClient } from "@/lib/mobileFinanceAuth";
import { verifyStaffFeature, type FeatureNeed, type MobileStaffRole } from "@/lib/mobileStaffAuth";
import type { Permissions } from "@/shared/features";

/**
 * Shared wrapper for /api/mobile/v1/* routes: checks the caller's role allows
 * the feature (any of `need`), builds a Firestore client as that caller (so
 * Firestore rules still apply), runs the handler, cleans up.
 */
type StaffHandler<T> = (ctx: { firestore: Firestore; uid: string; role: MobileStaffRole; perms: Permissions; who: string }) => Promise<T>;

export async function withMobileFeature<T>(request: Request, need: FeatureNeed, handler: StaffHandler<T>): Promise<NextResponse> {
  try {
    const verified = await verifyStaffFeature(request, need);
    if (!verified.ok) return verified.response;
    const { firestore, cleanup } = await getFinanceUserFirestoreClient(extractBearerToken(request)!);
    try {
      const data = await handler({ firestore, uid: verified.uid, role: verified.role, perms: verified.perms, who: verified.email ?? verified.fullName });
      return NextResponse.json({ success: true, ...(data as object), serverTime: new Date().toISOString() });
    } finally {
      await cleanup();
    }
  } catch (error) {
    return financeErrorResponse(error, " [mobile]");
  }
}
