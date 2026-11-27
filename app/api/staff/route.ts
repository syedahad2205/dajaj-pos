import { withAdmin } from "@/lib/staffApiRoute";
import { addStaff, listStaff } from "@/services/staffService";

export const dynamic = "force-dynamic";

/** GET — every Admin and Manager. */
export async function GET(request: Request) {
  return withAdmin(request, async () => ({ staff: await listStaff() }));
}

/** POST { email, name, role: "admin" | "manager", password? } — give someone access. */
export async function POST(request: Request) {
  const body = await request.json();
  return withAdmin(request, async (me) => ({ member: await addStaff(body, me) }));
}
