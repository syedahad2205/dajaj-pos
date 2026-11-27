import { NextResponse } from "next/server";
import { financeErrorResponse } from "@/lib/financeApiError";
import { ADMIN_ONLY, verifyMobileStaffRequest, verifyStaffFeature, type FeatureNeed } from "@/lib/mobileStaffAuth";

/**
 * Wrapper for Admin-only API routes that use Firebase Admin directly
 * (e.g. staff management): verifies the caller's ID token and that they are
 * an Admin, runs the handler, returns { success: true, ...data }.
 */
export async function withAdmin<T>(request: Request, handler: (me: { uid: string; email: string | null }) => Promise<T>): Promise<NextResponse> {
  try {
    const verified = await verifyMobileStaffRequest(request, ADMIN_ONLY);
    if (!verified.ok) return verified.response;
    const data = await handler({ uid: verified.uid, email: verified.email });
    return NextResponse.json({ success: true, ...(data as object) });
  } catch (error) {
    return financeErrorResponse(error, " [admin]");
  }
}

/** Same, for routes a custom role can be given (any of `need`). */
export async function withFeature<T>(request: Request, need: FeatureNeed, handler: (me: { uid: string; email: string | null }) => Promise<T>): Promise<NextResponse> {
  try {
    const verified = await verifyStaffFeature(request, need);
    if (!verified.ok) return verified.response;
    const data = await handler({ uid: verified.uid, email: verified.email });
    return NextResponse.json({ success: true, ...(data as object) });
  } catch (error) {
    return financeErrorResponse(error, " [staff]");
  }
}
