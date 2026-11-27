import { withAdmin } from "@/lib/staffApiRoute";
import { removeStaff, setManagerActive, setStaffRole } from "@/services/staffService";

export const dynamic = "force-dynamic";

/** PATCH { active?, roleId? } — pause / resume a staff member, or change their role. */
export async function PATCH(request: Request, { params }: { params: { uid: string } }) {
  const body = (await request.json()) as { active?: boolean; roleId?: string };
  return withAdmin(request, async () => {
    if (typeof body.roleId === "string") await setStaffRole(params.uid, body.roleId);
    if (typeof body.active === "boolean") await setManagerActive(params.uid, body.active);
    return {};
  });
}

/** DELETE — remove someone's access. */
export async function DELETE(request: Request, { params }: { params: { uid: string } }) {
  return withAdmin(request, async (me) => {
    await removeStaff(params.uid, me);
    return {};
  });
}
