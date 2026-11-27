import { withMobileFeature } from "@/lib/mobilePosRoute";
import { voidPosBill } from "@/services/posMobileService";

export const dynamic = "force-dynamic";

/** POST { reason } — mark a bill void (kept for the record, out of sales). Idempotent. */
export async function POST(request: Request, { params }: { params: { billId: string } }) {
  const body = (await request.clone().json().catch(() => ({}))) as { reason?: string };
  return withMobileFeature(request, [["bills", "write"]], async ({ firestore, who }) => {
    await voidPosBill(firestore, params.billId, body.reason ?? "", who);
    return { billId: params.billId, status: "void" };
  });
}
