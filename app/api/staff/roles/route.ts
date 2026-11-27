import { withAdmin } from "@/lib/staffApiRoute";
import { listRoles, saveRole } from "@/services/roleService";

export const dynamic = "force-dynamic";

/** GET — every custom role with how many people have it. Admin only. */
export async function GET(request: Request) {
  return withAdmin(request, async () => ({ roles: await listRoles() }));
}

/** POST { name, description?, perms } — create a role. Admin only. */
export async function POST(request: Request) {
  const body = await request.json();
  return withAdmin(request, async (me) => ({ role: await saveRole({ name: body.name, description: body.description, perms: body.perms }, me) }));
}
