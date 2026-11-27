import { withMobileFeature } from "@/lib/mobilePosRoute";
import { bulkSetStockStatus, getStockOverrides } from "@/services/stockService";

export const dynamic = "force-dynamic";

/** GET — which menu entries are marked out of stock. */
export async function GET(request: Request) {
  return withMobileFeature(request, [["stock", "read"]], async ({ firestore }) => ({ outOfStock: Object.keys((await getStockOverrides(firestore)).nodes) }));
}

/** POST { nodeIds: string[], outOfStock: boolean } — mark items out of / back in stock. */
export async function POST(request: Request) {
  const body = (await request.json()) as { nodeIds?: string[]; outOfStock?: boolean };
  return withMobileFeature(request, [["stock", "write"]], async ({ firestore }) => {
    await bulkSetStockStatus(body.nodeIds ?? [], body.outOfStock === true, firestore);
    return {};
  });
}
