import { NextResponse } from "next/server";
import { getAuthenticatedFirestoreForRequest } from "@/lib/firebaseServerApp";
import { financeErrorResponse } from "@/lib/financeApiError";
import { requireFeatureCaller } from "@/lib/financeRouteAuth";
import { getExpenseTrends } from "@/services/financeExpenseTrendsService";

export const dynamic = "force-dynamic";

/** GET ?months=6 — expenses per category per month (website and app Reports). Needs Reports (view). */
export async function GET(request: Request) {
  try {
    const { cleanup, firestore, userId } = await getAuthenticatedFirestoreForRequest(request);
    try {
      await requireFeatureCaller(userId, "reports", "read");
      const months = Number(new URL(request.url).searchParams.get("months") ?? 6) || 6;
      const trends = await getExpenseTrends(months, firestore);
      return NextResponse.json({ success: true, trends });
    } finally {
      await cleanup();
    }
  } catch (error) {
    return financeErrorResponse(error, "/reports/expense-trends GET");
  }
}
