import { withMobileFeature } from "@/lib/mobilePosRoute";
import { deleteMenuNodeTree, getMenuNodes, toggleMenuNodeAvailability, updateMenuNode, updateMenuNodePrice } from "@/lib/menu-builder";

export const dynamic = "force-dynamic";

/** PATCH { price?, isAvailable?, name? } — change one menu entry. */
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  const body = (await request.json()) as { price?: number; isAvailable?: boolean; name?: string };
  return withMobileFeature(request, [["menu", "write"]], async ({ firestore }) => {
    if (typeof body.price === "number") {
      if (!(body.price >= 0)) throw new Error("Price can't be negative.");
      await updateMenuNodePrice(params.id, body.price, firestore);
    }
    if (typeof body.isAvailable === "boolean") await toggleMenuNodeAvailability(params.id, body.isAvailable, firestore);
    if (typeof body.name === "string" && body.name.trim()) await updateMenuNode(params.id, { name: body.name.trim() }, firestore);
    return {};
  });
}

/** DELETE — remove an entry and everything under it. */
export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  return withMobileFeature(request, [["menu", "write"]], async ({ firestore }) => {
    await deleteMenuNodeTree(await getMenuNodes(firestore), params.id, firestore);
    return {};
  });
}
