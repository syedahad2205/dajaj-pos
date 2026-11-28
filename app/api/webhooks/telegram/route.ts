import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { handleTelegramUpdate } from "@/services/telegramClosingBot";
import type { TelegramUpdate } from "@/lib/telegram/api";

export const dynamic = "force-dynamic";
// Reading a sheet photo (orientation + two AI reads) takes ~20–40 s.
export const maxDuration = 60;

function secretMatches(received: string | null): boolean {
  const expected = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!expected || !received) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * POST — Telegram webhook for the Dajaj staff bot (services/telegramClosingBot.ts).
 * Telegram sends the secret given to setWebhook in this header; anything
 * without it is refused. Always answers 200 once accepted, so Telegram
 * doesn't keep retrying an update the bot already replied to.
 */
export async function POST(request: Request) {
  if (!secretMatches(request.headers.get("x-telegram-bot-api-secret-token"))) {
    return new NextResponse("Forbidden", { status: 403 });
  }
  const update = (await request.json().catch(() => null)) as TelegramUpdate | null;
  if (update && typeof update.update_id === "number") await handleTelegramUpdate(update);
  return NextResponse.json({ ok: true });
}
