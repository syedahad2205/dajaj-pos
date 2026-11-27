import { withAdmin } from "@/lib/staffApiRoute";
import { removeStaff, setManagerActive } from "@/services/staffService";

export const dynamic = "force-dynamic";

/** PATCH { active } — pause / resume a Manager. */
export async function PATCH(request: Request, { params }: { params: { uid: string } }) {
  const body = (await request.json()) as { active?: boolean };
  return withAdmin(request, async () => {
    await setManagerActive(params.uid, body.active !== false);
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
