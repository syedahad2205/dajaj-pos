/**
 * Customer feedback for Admins (server-side, Firebase Admin). Customers submit
 * through the QR page (services/feedbackService.ts); Admins review here via
 * app/api/admin/feedback/*.
 */
import { getAdminFirestore } from "@/lib/firebaseAdmin";

export interface FeedbackItem {
  id: string;
  customerName: string;
  mobileNumber: string | null;
  userEmail: string;
  feedback: string;
  status: "new" | "reviewed";
  createdAt: string | null;
}

export async function listFeedback(): Promise<FeedbackItem[]> {
  const snap = await getAdminFirestore().collection("feedback").orderBy("createdAt", "desc").limit(300).get();
  return snap.docs.map((d) => {
    const x = d.data() as Record<string, unknown> & { createdAt?: { toDate?: () => Date } };
    return {
      id: d.id,
      customerName: String(x.customerName ?? x.userName ?? ""),
      mobileNumber: (x.mobileNumber as string | null) ?? null,
      userEmail: String(x.userEmail ?? ""),
      feedback: String(x.feedback ?? ""),
      status: x.status === "reviewed" ? "reviewed" : "new",
      createdAt: x.createdAt?.toDate?.().toISOString() ?? null,
    };
  });
}

export async function markReviewed(id: string): Promise<void> {
  await getAdminFirestore().collection("feedback").doc(id).update({ status: "reviewed" });
}

export async function deleteFeedbackItem(id: string): Promise<void> {
  await getAdminFirestore().collection("feedback").doc(id).delete();
}
