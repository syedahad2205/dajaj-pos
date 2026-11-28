import { withAdmin } from "@/lib/staffApiRoute";
import { createTelegramLinkCode } from "@/services/telegramClosingBot";

export const dynamic = "force-dynamic";

/** POST — a one-time, 24-hour link that connects this person's Telegram to the Dajaj bot. Admin only. */
export async function POST(request: Request, { params }: { params: { uid: string } }) {
  return withAdmin(request, async (me) => createTelegramLinkCode(params.uid, me.uid));
}
