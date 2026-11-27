import { NextResponse } from "next/server";
import { getAuthenticatedFirestoreForRequest } from "@/lib/firebaseServerApp";
import { financeErrorResponse } from "@/lib/financeApiError";
import { requireFeatureCaller, callerCan } from "@/lib/financeRouteAuth";
import { getFinanceDashboardSummary } from "@/services/financeDashboardService";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { cleanup, firestore, userId } = await getAuthenticatedFirestoreForRequest(request);
    try {
      await requireFeatureCaller(userId, "financeDashboard", "read");
      const [summary, isAdmin] = await Promise.all([
        getFinanceDashboardSummary(firestore),
        callerCan(userId, "ownerWithdrawals", "read"),
      ]);
      // Owner payouts only for roles that can see Owner withdrawals.
      if (!isAdmin) {
        delete summary.cards.monthlyWithdrawn;
        delete summary.cards.monthlyWithdrawnOwner;
        delete summary.cards.monthlyWithdrawnPartner;
        delete summary.cards.monthlyRetainedProfit;
      }
      return NextResponse.json({ success: true, summary });
    } finally {
      await cleanup();
    }
  } catch (error) {
    return financeErrorResponse(error, "/dashboard GET");
  }
}
