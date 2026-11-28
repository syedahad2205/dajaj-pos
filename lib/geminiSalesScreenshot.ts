// ─────────────────────────────────────────────────────────────────────────
// Isolated Gemini client that reads ONE sales figure from a screenshot of
// the PhonePe Business, Zomato partner or Swiggy partner dashboard. Used by
// the Telegram closing bot (services/telegramClosingBot.ts), which shows the
// result to the staff member before anything is saved.
//
// Same provider/key as the other readers (GEMINI_API_KEY / GEMINI_MODEL),
// kept separate like lib/geminiDailyClosingVision.ts so each reader can
// change on its own. Read only — never writes anything.
// ─────────────────────────────────────────────────────────────────────────

import { fetchGeminiWithRetry } from "@/lib/geminiRetry";

const DEFAULT_MODEL = "gemini-3.1-flash-lite";
const REQUEST_TIMEOUT_MS = 25_000;

export type SalesPlatform = "phonepe" | "zomato" | "swiggy";

export interface SalesScreenshotReading {
  platform: SalesPlatform | null;
  /** The figure the closing needs (see the prompt), or null if not visible. */
  amount: number | null;
  /** YYYY-MM-DD when the screen shows a single day, else null. */
  date: string | null;
  /** The screen shows a range of more than one day. */
  multiDay: boolean;
}

const PROMPT = `This is a screenshot from a restaurant's sales dashboard. Identify the app and read ONE figure.

- PhonePe Business (purple, "PhonePe", Payments / Transactions screen): platform "phonepe". amount = the total payment AMOUNT received for the selected period (not the number of transactions, not settlements).
- Zomato restaurant partner (red, "Zomato", Business reports / Live tracking / Sales): platform "zomato". amount = the "Sales" (or "Total sales") figure for the day.
- Swiggy partner (orange, "Swiggy", Business metrics): platform "swiggy". amount = "Net Sales" (not gross sales, not orders).
- Anything else: platform null, amount null.

"date": the single day the figure covers, as YYYY-MM-DD (Indian dates are day/month/year; "Today"/"Yesterday" without a date → null). If the screen shows a range of more than one day, set multiDay true and date null.
Return amount as a plain number in rupees (₹1,234.50 → 1234.5). null if you cannot clearly see it. Never guess.`;

const SCHEMA = {
  type: "OBJECT",
  properties: {
    platform: { type: "STRING", enum: ["phonepe", "zomato", "swiggy"], nullable: true },
    amount: { type: "NUMBER", nullable: true },
    date: { type: "STRING", nullable: true },
    multiDay: { type: "BOOLEAN" },
  },
  required: ["platform", "amount", "date", "multiDay"],
};

export async function readSalesScreenshot(base64Data: string, mimeType: string): Promise<SalesScreenshotReading> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("The AI reader isn't configured (missing GEMINI_API_KEY).");
  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetchGeminiWithRetry(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: PROMPT }, { inlineData: { mimeType, data: base64Data } }] }],
        generationConfig: { responseMimeType: "application/json", responseSchema: SCHEMA, temperature: 0, maxOutputTokens: 512 },
      }),
    });
    if (!res.ok) throw new Error(`The AI reader is temporarily unavailable (HTTP ${res.status}).`);
    const payload = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }> };
    const text = payload.candidates?.[0]?.content?.parts?.find((p) => !p.thought && p.text)?.text;
    const raw = JSON.parse(text ?? "{}") as Record<string, unknown>;
    const platform = raw.platform === "phonepe" || raw.platform === "zomato" || raw.platform === "swiggy" ? raw.platform : null;
    const amount = typeof raw.amount === "number" && Number.isFinite(raw.amount) && raw.amount >= 0 ? Math.round(raw.amount * 100) / 100 : null;
    const date = typeof raw.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : null;
    return { platform, amount, date, multiDay: raw.multiDay === true };
  } finally {
    clearTimeout(timer);
  }
}
