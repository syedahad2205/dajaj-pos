// ─────────────────────────────────────────────────────────────────────────
// Isolated Gemini client that turns a staff member's free-text Telegram
// message into structured actions for the Dajaj bot
// (services/telegramClosingBot.ts):
//   - corrections to the Daily Closing draft ("Zomato was 3200", "Tandoori
//     opening should be 3", "remove the garlic line"),
//   - a new expense to record ("paid 3240 to Sana Bakery for khuboos by UPI"),
//   - changes to an expense waiting for confirmation ("from cash", "category oil").
// The AI only proposes. The bot applies every action through its own checks,
// shows the result, and nothing is saved until the person taps Save.
// Same provider/key as the other readers (GEMINI_API_KEY / GEMINI_MODEL).
// ─────────────────────────────────────────────────────────────────────────

import { fetchGeminiWithRetry } from "@/lib/geminiRetry";

const DEFAULT_MODEL = "gemini-3.1-flash-lite";
const REQUEST_TIMEOUT_MS = 20_000;

export type ClosingOp =
  | { op: "set_sales"; platform: "upi" | "zomato" | "swiggy"; amount: number }
  | { op: "set_closing_cash"; amount: number }
  | { op: "set_juice"; revenue: number; collected: number }
  | { op: "set_pigmi"; amount: number }
  | { op: "set_expense_amount"; index: number; amount: number }
  | { op: "set_expense_category"; index: number; category: string }
  | { op: "set_expense_note"; index: number; note: string }
  | { op: "remove_expense"; index: number }
  | { op: "add_expense"; category: string; amount: number; note: string }
  | { op: "set_stock"; item: string; field: "opening" | "closing" | "order"; value: string }
  | { op: "clear_stock"; item: string }
  | { op: "set_shawarma"; key: "khubbusRoll" | "khubbusPlate" | "rumaliRoll" | "rumaliPlate"; value: number };

export interface EntryFields {
  amount: number | null;
  payee: string | null;
  category: string | null;
  account: string | null;
  paymentMethod: "cash" | "upi" | "card" | "bank_transfer" | "cheque" | "other" | null;
  date: string | null;
  time: string | null;
  notes: string | null;
  referenceNumber: string | null;
}

export interface BotIntent {
  intent: "closing_edit" | "new_entry" | "entry_edit" | "unknown";
  closingOps: ClosingOp[];
  entry: EntryFields | null;
  /** Short reason when intent is unknown (e.g. "That looks like a question"). */
  note: string | null;
}

export interface IntentContext {
  today: string;
  /** Plain-text view of the Daily Closing draft, or null if none is open. */
  closing: string | null;
  /** Plain-text view of the expense waiting for confirmation, or null. */
  entry: string | null;
  expenseCategories: string[];
  accounts: string[];
  stockItems: string[];
}

const NUM = { type: "NUMBER", nullable: true };
const STR = { type: "STRING", nullable: true };

const SCHEMA = {
  type: "OBJECT",
  properties: {
    intent: { type: "STRING", enum: ["closing_edit", "new_entry", "entry_edit", "unknown"] },
    closingOps: {
      type: "ARRAY",
      maxItems: 20,
      items: {
        type: "OBJECT",
        properties: {
          op: {
            type: "STRING",
            enum: [
              "set_sales", "set_closing_cash", "set_juice", "set_pigmi", "set_expense_amount", "set_expense_category",
              "set_expense_note", "remove_expense", "add_expense", "set_stock", "clear_stock", "set_shawarma",
            ],
          },
          platform: { type: "STRING", enum: ["upi", "zomato", "swiggy"], nullable: true },
          amount: NUM,
          revenue: NUM,
          collected: NUM,
          index: NUM,
          category: STR,
          note: STR,
          item: STR,
          field: { type: "STRING", enum: ["opening", "closing", "order"], nullable: true },
          value: STR,
          key: { type: "STRING", enum: ["khubbusRoll", "khubbusPlate", "rumaliRoll", "rumaliPlate"], nullable: true },
        },
        propertyOrdering: ["op", "platform", "index", "item", "field", "key", "category", "note", "amount", "revenue", "collected", "value"],
        required: ["op"],
      },
    },
    entry: {
      type: "OBJECT",
      nullable: true,
      properties: {
        amount: NUM,
        payee: STR,
        category: STR,
        account: STR,
        paymentMethod: { type: "STRING", enum: ["cash", "upi", "card", "bank_transfer", "cheque", "other"], nullable: true },
        date: STR,
        time: STR,
        notes: STR,
        referenceNumber: STR,
      },
      propertyOrdering: ["amount", "payee", "category", "account", "paymentMethod", "date", "time", "notes", "referenceNumber"],
    },
    note: STR,
  },
  propertyOrdering: ["intent", "closingOps", "entry", "note"],
  required: ["intent", "closingOps"],
};

function buildPrompt(message: string, ctx: IntentContext): string {
  return `You help staff of DAJAJ, a restaurant in India, through a Telegram bot. Turn their message into actions. Today is ${ctx.today}. Amounts are rupees.

What is open right now:
${ctx.closing ? `DAILY CLOSING DRAFT (not saved yet):\n${ctx.closing}` : "No Daily Closing draft is open."}
${ctx.entry ? `EXPENSE WAITING FOR CONFIRMATION:\n${ctx.entry}` : "No expense is waiting for confirmation."}

Expense categories (use one of these names exactly): ${ctx.expenseCategories.join(", ") || "(none)"}
Accounts (money comes out of one of these): ${ctx.accounts.join(", ") || "(none)"}
Stock items (use these names exactly): ${ctx.stockItems.join(", ") || "(none)"}

Decide "intent":
- "entry_edit": an expense is waiting and the message changes it ("from cash", "category oil", "it was 300", "yesterday"). Put ONLY the changed fields in "entry", others null.
- "closing_edit": the message corrects the Daily Closing draft. Put one action per change in "closingOps":
  set_sales {platform upi|zomato|swiggy, amount} — UPI = PhonePe. · set_closing_cash {amount} (negative if they say outstanding/short/minus) · set_juice {revenue, collected} · set_pigmi {amount; 0 removes it}
  set_expense_amount {index, amount} · set_expense_category {index, category} · set_expense_note {index, note} · remove_expense {index} · add_expense {category, amount, note} — "index" is the expense's number in the draft (1, 2, 3…); find it by its name if they don't give the number.
  set_stock {item, field opening|closing|order, value as text e.g. "3", "4½"} · clear_stock {item}
  set_shawarma {key khubbusRoll|khubbusPlate|rumaliRoll|rumaliPlate, value}
- "new_entry": they want to record a new expense / payment that is NOT a Daily Closing line ("paid 3240 to Sana Bakery for khuboos by UPI", "bought gas cylinder 1100 cash"). Fill "entry": amount, payee (who was paid), category (from the list, by meaning), account (from the list if they say which, else null), paymentMethod, date (YYYY-MM-DD; "yesterday" = the day before today; null if not said), time (HH:mm or null), notes, referenceNumber.
  If a Daily Closing draft is open and the message is a cash expense of that day's closing ("add 180 oil"), prefer closing_edit add_expense. Use new_entry when they say "entry", "record", "paid … from bank/UPI", or no draft is open.
- "unknown": anything else (questions, chit-chat, unclear). Explain briefly in "note".
Never invent numbers that are not in the message. Leave out anything you are not sure about.

Message: """${message.slice(0, 1000)}"""`;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 100) / 100 : null);
const str = (v: unknown, max = 120) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

function coerceOp(raw: Record<string, unknown>): ClosingOp | null {
  const amount = num(raw.amount);
  const index = num(raw.index);
  switch (raw.op) {
    case "set_sales":
      return (raw.platform === "upi" || raw.platform === "zomato" || raw.platform === "swiggy") && amount !== null && amount >= 0
        ? { op: "set_sales", platform: raw.platform, amount }
        : null;
    case "set_closing_cash":
      return amount !== null ? { op: "set_closing_cash", amount } : null;
    case "set_juice": {
      const revenue = num(raw.revenue);
      return revenue !== null ? { op: "set_juice", revenue, collected: num(raw.collected) ?? 0 } : null;
    }
    case "set_pigmi":
      return amount !== null ? { op: "set_pigmi", amount } : null;
    case "set_expense_amount":
      return index !== null && amount !== null ? { op: "set_expense_amount", index, amount } : null;
    case "set_expense_category":
      return index !== null && str(raw.category) ? { op: "set_expense_category", index, category: str(raw.category)! } : null;
    case "set_expense_note":
      return index !== null ? { op: "set_expense_note", index, note: str(raw.note, 200) ?? "" } : null;
    case "remove_expense":
      return index !== null ? { op: "remove_expense", index } : null;
    case "add_expense":
      return str(raw.category) && amount !== null ? { op: "add_expense", category: str(raw.category)!, amount, note: str(raw.note, 200) ?? "" } : null;
    case "set_stock":
      return str(raw.item) && (raw.field === "opening" || raw.field === "closing" || raw.field === "order") && (str(raw.value, 12) ?? num(raw.amount)) !== null
        ? { op: "set_stock", item: str(raw.item)!, field: raw.field, value: str(raw.value, 12) ?? String(num(raw.amount)) }
        : null;
    case "clear_stock":
      return str(raw.item) ? { op: "clear_stock", item: str(raw.item)! } : null;
    case "set_shawarma": {
      const key = raw.key;
      const value = num(raw.value) ?? num(Number(raw.value)) ?? amount;
      return (key === "khubbusRoll" || key === "khubbusPlate" || key === "rumaliRoll" || key === "rumaliPlate") && value !== null
        ? { op: "set_shawarma", key, value }
        : null;
    }
    default:
      return null;
  }
}

export async function interpretBotMessage(message: string, ctx: IntentContext): Promise<BotIntent> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("The AI isn't configured (missing GEMINI_API_KEY).");
  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetchGeminiWithRetry(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: buildPrompt(message, ctx) }] }],
        generationConfig: { responseMimeType: "application/json", responseSchema: SCHEMA, temperature: 0, maxOutputTokens: 2048 },
      }),
    });
    if (!res.ok) throw new Error(`The AI is temporarily unavailable (HTTP ${res.status}).`);
    const payload = (await res.json()) as { candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string; thought?: boolean }> } }> };
    const text = payload.candidates?.[0]?.content?.parts?.find((p) => !p.thought && p.text)?.text;
    const raw = JSON.parse(text ?? "{}") as Record<string, unknown>;
    const intent = raw.intent === "closing_edit" || raw.intent === "new_entry" || raw.intent === "entry_edit" ? raw.intent : "unknown";
    const closingOps = Array.isArray(raw.closingOps)
      ? raw.closingOps.map((o) => (typeof o === "object" && o ? coerceOp(o as Record<string, unknown>) : null)).filter((o): o is ClosingOp => o !== null)
      : [];
    let entry: EntryFields | null = null;
    if (raw.entry && typeof raw.entry === "object") {
      const e = raw.entry as Record<string, unknown>;
      const method = e.paymentMethod;
      entry = {
        amount: num(e.amount),
        payee: str(e.payee),
        category: str(e.category),
        account: str(e.account),
        paymentMethod:
          method === "cash" || method === "upi" || method === "card" || method === "bank_transfer" || method === "cheque" || method === "other" ? method : null,
        date: typeof e.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(e.date) ? e.date : null,
        time: typeof e.time === "string" && /^\d{2}:\d{2}$/.test(e.time) ? e.time : null,
        notes: str(e.notes, 200),
        referenceNumber: str(e.referenceNumber, 60),
      };
    }
    return { intent, closingOps, entry, note: str(raw.note, 200) };
  } finally {
    clearTimeout(timer);
  }
}
