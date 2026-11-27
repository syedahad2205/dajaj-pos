import { withMobileFeature } from "@/lib/mobilePosRoute";
import { listPosBills, syncPosBill, type SyncPosBillInput } from "@/services/posMobileService";

export const dynamic = "force-dynamic";

/** GET ?date=YYYY-MM-DD — that business day's bills (India time), newest first. */
export async function GET(request: Request) {
  const date = new URL(request.url).searchParams.get("date") ?? "";
  return withMobileFeature(request, [["bills", "read"], ["pos", "read"]], async ({ firestore }) => ({ bills: await listPosBills(firestore, date) }));
}

/**
 * POST — sync one bill made on the device (possibly offline). Idempotent on
 * clientBillId: a retry returns the bill (and number) already created.
 */
export async function POST(request: Request) {
  const body = (await request.clone().json().catch(() => ({}))) as SyncPosBillInput;
  return withMobileFeature(request, [["pos", "write"]], async ({ firestore, who }) => ({ bill: await syncPosBill(firestore, body, who) }));
}
