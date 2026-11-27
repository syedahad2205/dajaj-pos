import { NextResponse } from "next/server";
import { financeErrorResponse } from "@/lib/financeApiError";
import { extractBearerToken, getFinanceUserFirestoreClient, verifyFinanceAccessRequest } from "@/lib/mobileRouteHelpers";
import { getDailyClosingStockView, updateDailyClosingStock } from "@/services/financeClosingService";

export const dynamic = "force-dynamic";

/**
 * Mobile twin of /api/finance/closing/[date]/stock.
 * GET   — the day's stock rows, shawarma counts, prices, expected openings, estimated sales.
 * PATCH — { rows: [{ itemId, opening, closing, order, mismatchReason }], shawarmaSold: {…} }.
 *         Full-state write (the app always sends the whole table), so replaying it
 *         from the offline queue is naturally idempotent.
 */
async function withStockFirestore<T>(
  request: Request,
  run: (firestore: Awaited<ReturnType<typeof getFinanceUserFirestoreClient>>["firestore"]) => Promise<T>,
): Promise<NextResponse> {
  try {
    const verified = await verifyFinanceAccessRequest(request);
    if (!verified.ok) return verified.response;
    const { firestore, cleanup } = await getFinanceUserFirestoreClient(extractBearerToken(request)!);
    try {
      const view = await run(firestore);
      return NextResponse.json({ success: true, view, serverTime: new Date().toISOString() });
    } finally {
      await cleanup();
    }
  } catch (error) {
    return financeErrorResponse(error, " [mobile stock]");
  }
}

export async function GET(request: Request, { params }: { params: { date: string } }) {
  return withStockFirestore(request, (firestore) => getDailyClosingStockView(params.date, firestore));
}

export async function PATCH(request: Request, { params }: { params: { date: string } }) {
  const body = await request.clone().json().catch(() => ({}));
  return withStockFirestore(request, async (firestore) => {
    await updateDailyClosingStock(params.date, { rows: body.rows ?? [], shawarmaSold: body.shawarmaSold }, firestore);
    return getDailyClosingStockView(params.date, firestore);
  });
}
