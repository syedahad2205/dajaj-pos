import { withFeature } from "@/lib/staffApiRoute";
import { listFeedback } from "@/services/feedbackAdminService";

export const dynamic = "force-dynamic";

/** GET — customer feedback, newest first. */
export async function GET(request: Request) {
  return withFeature(request, [["feedback", "read"]], async () => ({ feedback: await listFeedback() }));
}
