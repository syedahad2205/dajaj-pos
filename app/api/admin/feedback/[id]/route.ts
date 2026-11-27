import { withAdmin } from "@/lib/staffApiRoute";
import { deleteFeedbackItem, markReviewed } from "@/services/feedbackAdminService";

export const dynamic = "force-dynamic";

/** PATCH — mark as reviewed. */
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  return withAdmin(request, async () => {
    await markReviewed(params.id);
    return {};
  });
}

/** DELETE — remove a feedback entry. */
export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  return withAdmin(request, async () => {
    await deleteFeedbackItem(params.id);
    return {};
  });
}
