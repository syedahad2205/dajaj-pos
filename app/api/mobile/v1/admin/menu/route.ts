import { withMobileAdmin } from "@/lib/mobilePosRoute";
import { buildMenuTree, createMenuNode, getMenuNodes, type MenuNodeInput } from "@/lib/menu-builder";

export const dynamic = "force-dynamic";

/** GET — the full menu tree (categories → items → options), incl. unavailable ones. */
export async function GET(request: Request) {
  return withMobileAdmin(request, async ({ firestore }) => ({ menu: buildMenuTree(await getMenuNodes(firestore)) }));
}

/** POST MenuNodeInput — add a category / item / option (same rules as the web Menu builder). */
export async function POST(request: Request) {
  const input = (await request.json()) as MenuNodeInput;
  return withMobileAdmin(request, async ({ firestore }) => {
    await createMenuNode(input, firestore);
    return {};
  });
}
