import { NextResponse } from "next/server";
import { getAuthenticatedFirestoreForRequest } from "@/lib/firebaseServerApp";
import { financeErrorResponse } from "@/lib/financeApiError";
import { getPosDaySummary } from "@/services/posMobileService";

export const dynamic = "force-dynamic";

/**
 * GET — the day's POS bill totals (Cash / UPI / Card, voids excluded) for the
 * Daily Closing page. Bills are staff-only in the Firestore rules, so this
 * works for Admin and store Manager; a Finance Manager gets a permission error
 * and the page simply doesn't show the card.
 */
export async function GET(request: Request, { params }: { params: { date: string } }) {
  try {
    const { cleanup, firestore } = await getAuthenticatedFirestoreForRequest(request);
    try {
      return NextResponse.json({ success: true, summary: await getPosDaySummary(firestore, params.date) });
    } finally {
      await cleanup();
    }
  } catch (error) {
    return financeErrorResponse(error, "/closing/[date]/pos-summary GET");
  }
}
