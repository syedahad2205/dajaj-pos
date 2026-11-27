import { withMobileFeature } from "@/lib/mobilePosRoute";
import { getPosDaySummary } from "@/services/posMobileService";

export const dynamic = "force-dynamic";

/** GET ?date=YYYY-MM-DD — the day's POS bill totals for the app's Daily Closing. */
export async function GET(request: Request) {
  const date = new URL(request.url).searchParams.get("date") ?? "";
  return withMobileFeature(request, [["bills", "read"], ["pos", "read"], ["dailyClosing", "read"]], async ({ firestore }) => ({ summary: await getPosDaySummary(firestore, date) }));
}
