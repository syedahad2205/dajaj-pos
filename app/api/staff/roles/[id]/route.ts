import { withAdmin } from "@/lib/staffApiRoute";
import { deleteRole, saveRole } from "@/services/roleService";

export const dynamic = "force-dynamic";

/** PATCH { name, description?, perms } — change a role. Admin only. */
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  const body = await request.json();
  return withAdmin(request, async (me) => ({ role: await saveRole({ id: params.id, name: body.name, description: body.description, perms: body.perms }, me) }));
}

/** DELETE — remove a role nobody has. Admin only. */
export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  return withAdmin(request, async () => {
    await deleteRole(params.id);
    return {};
  });
}
