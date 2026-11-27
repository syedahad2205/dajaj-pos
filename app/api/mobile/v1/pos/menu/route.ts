import { withMobileFeature } from "@/lib/mobilePosRoute";
import { getPosMenu } from "@/services/posMobileService";

export const dynamic = "force-dynamic";

/** GET — the full menu tree (categories → variants → modifier groups → modifiers). The app caches it for offline billing. */
export async function GET(request: Request) {
  return withMobileFeature(request, [["pos", "read"], ["pos", "write"]], async ({ firestore }) => ({ menu: await getPosMenu(firestore) }));
}
