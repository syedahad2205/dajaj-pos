// ─────────────────────────────────────────────────────────────────────────
// Dajaj Telegram bot — Daily Closing from a photo of the paper sheet.
//
// Flow (one private chat per staff member):
//   1. An Admin makes a one-time link on Staff & Roles → the staff member
//      opens it, Telegram sends "/start <code>", and their Telegram account
//      is linked to their Dajaj login (telegram_links).
//   2. They send a photo of the "DAILY CLOSING & STOCK" sheet. The bot reads
//      it with the SAME reader as the website's "Read from Image"
//      (services/dailyClosingImageService.ts) for the next open day, and keeps
//      the result as a draft (telegram_drafts).
//   3. They send PhonePe / Zomato / Swiggy screenshots (or type the figures),
//      fix anything with short commands, and tap "Save closing".
//   4. Saving goes through the EXISTING service functions
//      (addDailyClosingExpenses, addDailyClosingDeposit,
//      updateDailyClosingStock, updateDailyClosingSales, closeDailyClosing)
//      with a Firestore client signed in AS that staff member
//      (lib/telegram/actAsStaff.ts): same rules, same checks, same audit log.
//
// Bot bookkeeping (links, link codes, drafts, seen updates) lives in
// telegram_* collections written with the Admin SDK only; the Firestore
// rules' default deny keeps every client out of them.
// ─────────────────────────────────────────────────────────────────────────

import { randomBytes } from "crypto";
import sharp from "sharp";
import type { Firestore as AdminFirestore } from "firebase-admin/firestore";
import { getAdminFirestore } from "@/lib/firebaseAdmin";
import { getStaffAccess } from "@/services/roleService";
import { can } from "@/shared/features";
import { firestoreAsStaff } from "@/lib/telegram/actAsStaff";
import {
  answerCallback,
  clearButtons,
  downloadFile,
  esc,
  sendMessage,
  sendTyping,
  type InlineKeyboard,
  type TelegramCallbackQuery,
  type TelegramMessage,
  type TelegramUpdate,
} from "@/lib/telegram/api";
import { detectSheetTitleEdge, parseQuantity } from "@/lib/geminiDailyClosingVision";
import { readSalesScreenshot, type SalesPlatform } from "@/lib/geminiSalesScreenshot";
import { analyzeDailyClosingImage } from "@/services/dailyClosingImageService";
import {
  addDailyClosingDeposit,
  addDailyClosingExpenses,
  closeDailyClosing,
  getDailyClosingStockView,
  getDailyClosingView,
  getDailyClosingWorkTarget,
  updateDailyClosingSales,
  updateDailyClosingStock,
} from "@/services/financeClosingService";
import type { CashDepositType, FinanceAccount, FinancePaymentMethod } from "@/lib/finance";
import { istDateKey } from "@/shared/dates";
import type { Permissions } from "@/shared/features";
import { interpretBotMessage, type ClosingOp, type EntryFields } from "@/lib/geminiBotIntent";
import { EMPTY_AI_EXTRACTION, type AIExtractedPayment } from "@/lib/quickEntry";
import { analyzeQuickEntryScreenshot, findDuplicateCandidates, pickDefaultAccount, saveQuickEntryTransaction } from "@/services/quickEntryService";
import { matchPayeeRule } from "@/services/quickEntryPayeeRulesService";
import { getFinanceAccounts } from "@/services/financeAccountsService";
import { getExpenseCategories } from "@/services/financeCategoriesService";

// ── Collections ────────────────────────────────────────────────────────────

const LINKS = "telegram_links"; // {telegramUserId} → { uid, name, chatId, linkedAt }
const CODES = "telegram_link_codes"; // {code} → { uid, name, createdBy, createdAt, expiresAt, usedAt }
const DRAFTS = "telegram_drafts"; // {chatId} → Draft
const SEEN = "telegram_updates"; // {update_id} → { at } (Telegram retries; never handle one twice)

const LINK_CODE_TTL_MS = 24 * 60 * 60 * 1000;

// ── Business rules from the owner (same as the closing skill) ──────────────

/** The sheet writes these orders in whole chickens; Dajaj counts pieces. */
const ORDER_PIECES_PER_UNIT: Record<string, number> = { tikka: 8, tandoorikebab: 4 };
const STOCK_MISMATCH_REASON = "Opening as per daily sheet";
/** Clockwise rotation that turns the photo upright, given which edge the sheet's title faces (same as the website). */
const ROTATION_FOR_TITLE_EDGE: Record<string, number> = { top: 0, right: 270, bottom: 180, left: 90 };

// ── Draft ──────────────────────────────────────────────────────────────────

interface DraftExpense {
  label: string;
  categoryId: string | null;
  categoryName: string | null;
  amount: number | null;
  remarks: string;
}

interface DraftDeposit {
  type: CashDepositType;
  typeLabel: string;
  amount: number | null;
  remarks: string;
}

interface DraftStockRow {
  itemId: string;
  itemName: string;
  opening: number | null;
  closing: number | null;
  order: number | null;
  /** Shown when the sheet's order was converted from chickens to pieces. */
  orderNote: string | null;
  expectedOpening: number | null;
  mismatchReason: string | null;
}

interface Draft {
  uid: string;
  date: string;
  createdAt: number;
  openingCash: number;
  sheetOpening: number | null;
  categories: Array<{ id: string; name: string }>;
  expenses: DraftExpense[];
  deposits: DraftDeposit[];
  juiceLab: { revenue: number; collected: number } | null;
  stock: DraftStockRow[];
  /** Every active stock item, in sheet order — lets a typed edit add a row the reader missed. */
  stockItems?: Array<{ id: string; name: string }>;
  /** Per item: yesterday's closing + order (only when yesterday has stock). */
  expectedOpening?: Record<string, number | null>;
  shawarma: Record<string, number> | null;
  closingCash: number | null;
  upi: number | null;
  zomato: number | null;
  swiggy: number | null;
  warnings: string[];
  /** The stock / Juice Lab / shawarma half of the sheet couldn't be read — Save stays blocked. */
  countsMissing?: boolean;
  summaryMessageId: number | null;
  /** Steps already written during a Save that later failed — a retry must not add them twice. */
  saved: { expenses: boolean; deposits: number };
}

interface Link {
  uid: string;
  name: string;
  chatId: number;
  /** Set by /check: the next photo before this time is only read, never drafted. */
  checkUntil?: number | null;
  /** Set by /entry: the next photo before this time is a receipt / payment to record. */
  entryUntil?: number | null;
}

const db = (): AdminFirestore => getAdminFirestore();

async function getDraft(chatId: number): Promise<Draft | null> {
  const snap = await db().collection(DRAFTS).doc(String(chatId)).get();
  return snap.exists ? (snap.data() as Draft) : null;
}

/** Read-modify-write in a transaction: screenshots sent together arrive as parallel requests. */
async function updateDraft(chatId: number, change: (draft: Draft) => void): Promise<Draft | null> {
  const ref = db().collection(DRAFTS).doc(String(chatId));
  return db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const draft = snap.data() as Draft;
    change(draft);
    tx.set(ref, draft);
    return draft;
  });
}

async function deleteDraft(chatId: number): Promise<void> {
  await db().collection(DRAFTS).doc(String(chatId)).delete();
}

// ── Linking (called from the Staff & Roles page) ───────────────────────────

/** Creates a one-time, 24-hour link for a staff member. Admin only (checked by the route). */
export async function createTelegramLinkCode(uid: string, createdBy: string): Promise<{ url: string; expiresAt: number }> {
  const access = await getStaffAccess(uid);
  if (!access) throw new Error("This person has no active access to Dajaj.");
  const username = process.env.TELEGRAM_BOT_USERNAME?.replace(/^@/, "");
  if (!username) throw new Error("The Telegram bot isn't set up yet (TELEGRAM_BOT_USERNAME is missing).");
  const code = randomBytes(12).toString("base64url");
  const expiresAt = Date.now() + LINK_CODE_TTL_MS;
  await db().collection(CODES).doc(code).set({ uid, name: access.fullName, createdBy, createdAt: Date.now(), expiresAt, usedAt: null });
  return { url: `https://t.me/${username}?start=${code}`, expiresAt };
}

async function linkFromCode(message: TelegramMessage, code: string): Promise<void> {
  const chatId = message.chat.id;
  const from = message.from;
  if (!from || message.chat.type !== "private") return;
  const codeRef = db().collection(CODES).doc(code);
  const result = await db().runTransaction(async (tx) => {
    const snap = await tx.get(codeRef);
    const data = snap.data() as { uid: string; name: string; expiresAt: number; usedAt: number | null } | undefined;
    if (!data) return "This link isn't valid. Ask the owner for a new one.";
    if (data.usedAt) return "This link was already used. Ask the owner for a new one.";
    if (data.expiresAt < Date.now()) return "This link has expired. Ask the owner for a new one.";
    tx.update(codeRef, { usedAt: Date.now(), telegramUserId: from.id });
    tx.set(db().collection(LINKS).doc(String(from.id)), { uid: data.uid, name: data.name, chatId, linkedAt: Date.now() });
    return { name: data.name };
  });
  if (typeof result === "string") {
    await sendMessage(chatId, result);
    return;
  }
  await sendMessage(
    chatId,
    `✅ Linked to Dajaj as <b>${esc(result.name)}</b>.\n\nTo do the daily closing, send a photo of the <b>Daily Closing &amp; Stock</b> sheet.\n\nSend /help any time to see what I can do.`,
  );
}

async function getLink(telegramUserId: number): Promise<Link | null> {
  const snap = await db().collection(LINKS).doc(String(telegramUserId)).get();
  return snap.exists ? (snap.data() as Link) : null;
}

// ── Formatting ─────────────────────────────────────────────────────────────

const rupees = (n: number | null | undefined): string =>
  n === null || n === undefined ? "—" : `${n < 0 ? "−" : ""}₹${Math.abs(n).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

function dayLabel(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  return d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

function problems(draft: Draft): string[] {
  const list: string[] = [];
  draft.expenses.forEach((e, i) => {
    if (e.amount === null) list.push(`Expense ${i + 1} (${e.label}) has no amount → <code>edit ${i + 1} 250</code>`);
    if (!e.categoryId) list.push(`Expense ${i + 1} (${e.label}) needs a category → <code>cat ${i + 1} Vegetables</code>`);
  });
  draft.deposits.forEach((d) => {
    if (d.amount === null) list.push(`${d.typeLabel} has no amount → <code>pigmi 500</code>`);
  });
  if (draft.countsMissing) {
    list.push("Stock, Juice Lab and shawarmas weren't read. Send /cancel, then the sheet photo again (flat, good light) — or fill this day on the website");
  }
  if (draft.closingCash === null) list.push("Closing cash is missing → <code>closing 300</code>");
  if (draft.upi === null) list.push("UPI (PhonePe) sales missing");
  if (draft.zomato === null) list.push("Zomato sales missing");
  if (draft.swiggy === null) list.push("Swiggy sales missing");
  return list;
}

function renderSummary(draft: Draft): string {
  const lines: string[] = [];
  lines.push(`📋 <b>Daily closing — ${esc(dayLabel(draft.date))}</b>`);
  const openingNote =
    draft.sheetOpening !== null && Math.abs(draft.sheetOpening - draft.openingCash) > 0.5 ? ` (sheet says ${rupees(draft.sheetOpening)} ⚠️)` : "";
  lines.push(`Opening cash: ${rupees(draft.openingCash)}${openingNote}`);

  lines.push("", "<b>Expenses</b>");
  if (draft.expenses.length === 0) lines.push("none");
  draft.expenses.forEach((e, i) => {
    const cat = e.categoryName ? esc(e.categoryName) : "⚠️ no category";
    const remark = e.remarks ? ` · ${esc(e.remarks)}` : "";
    lines.push(`${i + 1}. ${cat}${remark} — ${e.amount === null ? "⚠️ no amount" : rupees(e.amount)}`);
  });
  for (const d of draft.deposits) lines.push(`${esc(d.typeLabel)} deposit — ${d.amount === null ? "⚠️ no amount" : rupees(d.amount)}`);

  if (draft.juiceLab) {
    lines.push("", `<b>Juice Lab</b>: revenue ${rupees(draft.juiceLab.revenue)} · cash taken ${rupees(draft.juiceLab.collected)}`);
  }

  if (draft.stock.length > 0) {
    lines.push("", "<b>Stock</b> (opening / closing / order)");
    for (const r of draft.stock) {
      const mismatch = r.mismatchReason ? ` ⚠️ expected opening ${r.expectedOpening}` : "";
      const note = r.orderNote ? ` (${esc(r.orderNote)})` : "";
      lines.push(`${esc(r.itemName)}: ${r.opening ?? "—"} / ${r.closing ?? "—"} / ${r.order ?? "—"}${note}${mismatch}`);
    }
  }
  if (draft.shawarma) {
    const s = draft.shawarma;
    lines.push(`Shawarma — Khubbus ${s.khubbusRoll ?? 0} roll, ${s.khubbusPlate ?? 0} plate · Rumali ${s.rumaliRoll ?? 0} roll, ${s.rumaliPlate ?? 0} plate`);
  }

  lines.push("", "<b>Online sales</b>");
  lines.push(`UPI (PhonePe): ${draft.upi === null ? "⏳" : rupees(draft.upi)}`);
  lines.push(`Zomato: ${draft.zomato === null ? "⏳" : rupees(draft.zomato)}`);
  lines.push(`Swiggy: ${draft.swiggy === null ? "⏳" : rupees(draft.swiggy)}`);

  lines.push("", `<b>Closing cash: ${draft.closingCash === null ? "⚠️ missing" : rupees(draft.closingCash)}</b>`);

  if (draft.warnings.length > 0) lines.push("", ...draft.warnings.map((w) => `⚠️ ${w}`));

  const todo = problems(draft);
  if (todo.length > 0) {
    lines.push("", "<b>Still needed</b>", ...todo.map((p) => `• ${p}`));
    if (draft.upi === null || draft.zomato === null || draft.swiggy === null) {
      lines.push("", "Send screenshots of PhonePe Business, Zomato and Swiggy for this day, or type them: <code>upi 5400</code>, <code>zomato 3200</code>, <code>swiggy 2100</code>.");
    }
  } else {
    lines.push("", "Everything is filled in. Check it, then tap <b>Save closing</b>. Type /help to change something.");
  }
  return lines.join("\n");
}

async function showSummary(chatId: number, draft: Draft): Promise<void> {
  if (draft.summaryMessageId) await clearButtons(chatId, draft.summaryMessageId);
  const ready = problems(draft).length === 0;
  const keyboard: InlineKeyboard = ready
    ? [[{ text: "✅ Save closing", callback_data: "save" }], [{ text: "Cancel", callback_data: "cancel" }]]
    : [[{ text: "Cancel", callback_data: "cancel" }]];
  const sent = await sendMessage(chatId, renderSummary(draft), keyboard);
  await updateDraft(chatId, (d) => {
    d.summaryMessageId = sent.message_id;
  });
}

const HELP = `<b>Dajaj bot</b>

📷 <b>Daily closing</b>: send a photo of the Daily Closing &amp; Stock sheet. Then send PhonePe, Zomato and Swiggy screenshots, check the summary, and tap <b>Save closing</b>.

✏️ <b>Fix anything in plain words</b>, e.g.
<i>Tandoori opening is 3</i> · <i>Zomato was 3200</i> · <i>remove the garlic line</i> · <i>closing cash 450</i> · <i>add oil 180 for Anees</i> · <i>khubbus roll 45</i>
Short forms work too: <code>upi 5400</code> · <code>edit 3 250</code> · <code>tikka order 1</code> (chickens, like the sheet)

💳 <b>Record an expense</b> (Quick entry): send a receipt or payment screenshot with the caption <code>entry</code>, or just type it — <i>paid 3240 to Sana Bakery for khuboos by UPI</i>. Check it, then tap <b>Save entry</b>.

🔍 <b>Check only</b>: a sheet photo with the caption <code>check</code> — I read it and change nothing; for a closed day I list what differs from dajaj.in.

/summary — show the closing again
/cancel — throw away the expense or closing in progress (nothing saved)
/status — which day is open
/unlink — disconnect this Telegram account`;

// ── Image helpers ──────────────────────────────────────────────────────────

async function prepareSheetImage(data: Buffer): Promise<string> {
  // Upright per the photo's own EXIF, and no bigger than the website sends.
  const upright = await sharp(data).rotate().resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  const thumb = await sharp(upright).resize({ width: 512, height: 512, fit: "inside" }).jpeg({ quality: 70 }).toBuffer();
  const edge = await detectSheetTitleEdge(thumb.toString("base64"), "image/jpeg");
  const turn = edge ? ROTATION_FOR_TITLE_EDGE[edge] ?? 0 : 0;
  const final = turn ? await sharp(upright).rotate(turn).jpeg({ quality: 85 }).toBuffer() : upright;
  return final.toString("base64");
}

function imageFileId(message: TelegramMessage): string | null {
  if (message.photo?.length) return message.photo[message.photo.length - 1].file_id;
  if (message.document?.mime_type?.startsWith("image/")) return message.document.file_id;
  return null;
}

// ── Reading the sheet ──────────────────────────────────────────────────────

const stockKey = (text: string) => text.toLowerCase().replace(/kabab|kabob/g, "kebab").replace(/[^a-z]/g, "");

type SheetAnalysis = Awaited<ReturnType<typeof analyzeDailyClosingImage>>;
type StockView = Awaited<ReturnType<typeof getDailyClosingStockView>>;
type Extraction = SheetAnalysis["extraction"];

/** Downloads the photo, turns it upright and reads it with the website's sheet reader. */
async function readSheetPhoto(fileId: string, firestore: Parameters<typeof analyzeDailyClosingImage>[1]): Promise<SheetAnalysis> {
  const { data } = await downloadFile(fileId);
  const base64 = await prepareSheetImage(data);
  return analyzeDailyClosingImage({ base64Data: base64, mimeType: "image/jpeg" }, firestore);
}

/** Turns the reader's output into the lines the closing needs (owner's rules applied). */
function sheetToLines(extraction: Extraction, stockView: StockView | null) {
  const expenses: DraftExpense[] = extraction.items
    .filter((item) => !item.crossedOut)
    .map((item) => {
      const isSalary = item.categoryName?.toLowerCase() === "salary";
      const remark = isSalary ? item.rawLabel.replace(/\s*[–-]\s*salary$/i, "").trim() : item.rawLabel.trim();
      return {
        label: item.rawLabel,
        categoryId: item.categoryId,
        categoryName: item.categoryName,
        amount: item.amount,
        remarks: remark.toLowerCase() === (item.categoryName ?? "").toLowerCase() ? "" : remark,
      };
    });

  const deposits: DraftDeposit[] = extraction.deposits.map((d) => ({
    type: d.type as CashDepositType,
    typeLabel: d.typeLabel,
    amount: d.amount,
    remarks: "",
  }));

  let juiceLab: Draft["juiceLab"] = null;
  if (extraction.juiceLab?.revenue != null) {
    const { revenue, collected, pending } = extraction.juiceLab;
    juiceLab = { revenue, collected: collected ?? (pending != null ? Math.max(0, revenue - pending) : 0) };
  }

  const stock: DraftStockRow[] = [];
  for (const row of extraction.stock) {
    if (!row.itemId || !row.itemName) continue;
    const perUnit = ORDER_PIECES_PER_UNIT[stockKey(row.itemName)];
    const order = row.order !== null && perUnit ? row.order * perUnit : row.order;
    const expected = stockView?.hasPreviousStock ? stockView.expectedOpening[row.itemId] ?? null : null;
    const mismatch = expected !== null && row.opening !== null && Math.abs(expected - row.opening) > 0.001;
    stock.push({
      itemId: row.itemId,
      itemName: row.itemName,
      opening: row.opening,
      closing: row.closing,
      order,
      orderNote: row.order !== null && perUnit ? `${row.order} × ${perUnit} pieces` : null,
      expectedOpening: expected,
      mismatchReason: mismatch ? STOCK_MISMATCH_REASON : null,
    });
  }

  const shawarma = extraction.shawarma
    ? Object.fromEntries(Object.entries(extraction.shawarma).filter(([, v]) => v !== null).map(([k, v]) => [k, v as number]))
    : null;

  const closingCash = extraction.closingLine ? extraction.closingLine.amount * extraction.closingLine.sign : null;
  return { expenses, deposits, juiceLab, stock, shawarma, closingCash };
}

async function startFromSheet(chatId: number, link: Link, fullName: string, fileId: string): Promise<void> {
  await sendMessage(chatId, "📷 Reading the sheet… this takes about 30 seconds.");
  await sendTyping(chatId);

  const { firestore, cleanup } = await firestoreAsStaff(link.uid);
  try {
    const target = await getDailyClosingWorkTarget(firestore);
    const date = target.workDate;
    const day = await getDailyClosingView(date, firestore);
    if (day.locked) {
      await sendMessage(chatId, `${esc(dayLabel(date))} is already closed. Nothing to do.`);
      return;
    }
    if (day.expenses.length > 0 || day.deposits.length > 0) {
      await sendMessage(
        chatId,
        `${esc(dayLabel(date))} already has ${day.expenses.length} expense(s) and ${day.deposits.length} deposit(s) saved, probably from the website. To avoid adding them twice, please finish this day on the website.`,
      );
      return;
    }

    const { extraction, categories, aiError } = await readSheetPhoto(fileId, firestore);
    if (!extraction.readable) {
      await sendMessage(chatId, `❌ ${esc(aiError ?? "I couldn't read that photo.")}\n\nTake the photo flat, in good light, with the whole sheet in the frame, and send it again.`);
      return;
    }

    const warnings: string[] = [];
    if (aiError) warnings.push(aiError);
    if (extraction.date && extraction.date < date) {
      await sendMessage(
        chatId,
        `This sheet is dated ${esc(dayLabel(extraction.date))}, which is already closed. The next open day is ${esc(dayLabel(date))}.\n\nTo compare it with what's saved, send it again with the caption <code>check</code>.`,
      );
      return;
    }
    if (extraction.date && extraction.date > date) {
      await sendMessage(chatId, `This sheet is dated ${esc(dayLabel(extraction.date))}, but ${esc(dayLabel(date))} isn't closed yet. Send that day's sheet first.`);
      return;
    }
    if (!extraction.date) warnings.push(`I couldn't read the date on the sheet. I'm filling ${dayLabel(date)} — the next open day.`);

    const stockView = await getDailyClosingStockView(date, firestore);
    const lines = sheetToLines(extraction, stockView);
    const stockItems = [...stockView.config.items]
      .filter((i) => i.active)
      .sort((a, b) => a.displayOrder - b.displayOrder)
      .map((i) => ({ id: i.id, name: i.name }));

    const draft: Draft = {
      uid: link.uid,
      date,
      createdAt: Date.now(),
      openingCash: day.openingCash,
      sheetOpening: extraction.openingBalance,
      categories: categories.map((c) => ({ id: c.id, name: c.name })),
      ...lines,
      stockItems,
      expectedOpening: stockView.hasPreviousStock ? stockView.expectedOpening : {},
      upi: null,
      zomato: null,
      swiggy: null,
      warnings,
      countsMissing: !!aiError && lines.stock.length === 0 && !lines.juiceLab && !lines.shawarma,
      summaryMessageId: null,
      saved: { expenses: false, deposits: 0 },
    };
    await db().collection(DRAFTS).doc(String(chatId)).set(draft);
    console.log(`[telegram] ${fullName} started closing ${date} (${lines.expenses.length} expenses)`);
    await showSummary(chatId, draft);
  } finally {
    await cleanup();
  }
}

// ── Check mode: read a sheet, change nothing ───────────────────────────────

const CHECK_WINDOW_MS = 10 * 60 * 1000;
const SHAWARMA_LABEL: Record<string, string> = { khubbusRoll: "Khubbus roll", khubbusPlate: "Khubbus plate", rumaliRoll: "Rumali roll", rumaliPlate: "Rumali plate" };

/** Caption "check" (or "/check", "check only", …) on the photo. */
function wantsCheck(caption: string | undefined): boolean {
  return /^\s*\/?check\b/i.test(caption ?? "");
}

/** Reads the sheet and reports it; for a closed day, lists differences from what's saved. Never creates a draft or writes anything. */
async function checkSheet(chatId: number, link: Link, fileId: string): Promise<void> {
  await sendMessage(chatId, "🔍 Check only — I'll read the sheet and change nothing. About 30 seconds…");
  await sendTyping(chatId);

  const { firestore, cleanup } = await firestoreAsStaff(link.uid);
  try {
    const { extraction, aiError } = await readSheetPhoto(fileId, firestore);
    if (!extraction.readable) {
      await sendMessage(chatId, `❌ ${esc(aiError ?? "I couldn't read that photo.")}\n\nTake the photo flat, in good light, with the whole sheet in the frame.`);
      return;
    }
    const date = extraction.date;
    const saved = date ? await getDailyClosingView(date, firestore) : null;
    const stockView = date ? await getDailyClosingStockView(date, firestore) : null;
    const sheet = sheetToLines(extraction, stockView);

    const out: string[] = [];
    out.push(`🔍 <b>Sheet check — ${date ? esc(dayLabel(date)) : "date not readable"}</b>`, "<i>Nothing was saved or drafted.</i>");
    if (aiError) out.push(`⚠️ ${esc(aiError)}`);

    out.push("", "<b>What the sheet says</b>");
    out.push(`Opening balance: ${rupees(extraction.openingBalance)}`);
    if (sheet.expenses.length === 0) out.push("Expenses: none");
    sheet.expenses.forEach((e, i) => {
      out.push(`${i + 1}. ${e.categoryName ? esc(e.categoryName) : "⚠️ no category"}${e.remarks ? ` · ${esc(e.remarks)}` : ""} — ${e.amount === null ? "⚠️ no amount" : rupees(e.amount)}`);
    });
    for (const d of sheet.deposits) out.push(`${esc(d.typeLabel)} deposit — ${rupees(d.amount)}`);
    if (sheet.juiceLab) out.push(`Juice Lab: revenue ${rupees(sheet.juiceLab.revenue)} · cash taken ${rupees(sheet.juiceLab.collected)}`);
    for (const r of sheet.stock) {
      out.push(`${esc(r.itemName)}: ${r.opening ?? "—"} / ${r.closing ?? "—"} / ${r.order ?? "—"}${r.orderNote ? ` (${esc(r.orderNote)})` : ""}`);
    }
    if (sheet.shawarma) {
      const s = sheet.shawarma;
      out.push(`Shawarma — Khubbus ${s.khubbusRoll ?? 0} roll, ${s.khubbusPlate ?? 0} plate · Rumali ${s.rumaliRoll ?? 0} roll, ${s.rumaliPlate ?? 0} plate`);
    }
    out.push(`Closing cash: <b>${rupees(sheet.closingCash)}</b>`);

    if (!date) {
      out.push("", "I can't compare with dajaj.in without the date.");
    } else if (!saved?.locked) {
      out.push("", `${esc(dayLabel(date))} isn't closed on dajaj.in yet, so there's nothing saved to compare.`);
    } else {
      out.push("", "<b>Compared with dajaj.in</b>", ...compareWithSaved(sheet, extraction.openingBalance, saved, stockView));
    }
    await sendMessage(chatId, out.join("\n"));
  } finally {
    await cleanup();
  }
}

function compareWithSaved(
  sheet: ReturnType<typeof sheetToLines>,
  sheetOpening: number | null,
  saved: Awaited<ReturnType<typeof getDailyClosingView>>,
  stockView: StockView | null,
): string[] {
  const diffs: string[] = [];
  const near = (a: number, b: number) => Math.abs(a - b) < 0.5;

  if (sheetOpening !== null && !near(sheetOpening, saved.openingCash)) {
    diffs.push(`Opening: sheet ${rupees(sheetOpening)}, saved ${rupees(saved.openingCash)}`);
  }

  // Expenses: match lines by category + amount; whatever is left over differs.
  const savedLeft = saved.expenses.map((e) => ({ cat: e.categoryName.toLowerCase(), name: e.categoryName, amount: e.amount, remarks: e.remarks }));
  const sheetOnly: string[] = [];
  for (const e of sheet.expenses) {
    if (e.amount === null) continue;
    const i = savedLeft.findIndex((s) => s.cat === (e.categoryName ?? "").toLowerCase() && near(s.amount, e.amount as number));
    if (i >= 0) savedLeft.splice(i, 1);
    else sheetOnly.push(`${e.categoryName ?? e.label} ${rupees(e.amount)}`);
  }
  if (sheetOnly.length) diffs.push(`On the sheet but not saved: ${esc(sheetOnly.join(", "))}`);
  if (savedLeft.length) diffs.push(`Saved but not on the sheet: ${esc(savedLeft.map((s) => `${s.name}${s.remarks ? ` (${s.remarks})` : ""} ${rupees(s.amount)}`).join(", "))}`);

  const sheetDeposits = sheet.deposits.reduce((t, d) => t + (d.amount ?? 0), 0);
  if (!near(sheetDeposits, saved.depositTotal)) diffs.push(`Deposits: sheet ${rupees(sheetDeposits)}, saved ${rupees(saved.depositTotal)}`);

  const juiceRevenue = sheet.juiceLab?.revenue ?? 0;
  const juiceCollected = sheet.juiceLab?.collected ?? 0;
  if (!near(juiceRevenue, saved.juiceLabRevenue)) diffs.push(`Juice Lab revenue: sheet ${rupees(juiceRevenue)}, saved ${rupees(saved.juiceLabRevenue)}`);
  if (!near(juiceCollected, saved.juiceLabCollected)) diffs.push(`Juice Lab cash taken: sheet ${rupees(juiceCollected)}, saved ${rupees(saved.juiceLabCollected)}`);

  const savedStock = new Map((stockView?.stock ?? []).map((r) => [r.itemId, r]));
  for (const r of sheet.stock) {
    const s = savedStock.get(r.itemId);
    for (const field of ["opening", "closing", "order"] as const) {
      const a = r[field];
      const b = s?.[field] ?? null;
      if (a !== b && !(a !== null && b !== null && Math.abs(a - b) < 0.001)) {
        diffs.push(`${esc(r.itemName)} ${field}: sheet ${a ?? "—"}, saved ${b ?? "—"}`);
      }
    }
  }
  if (sheet.shawarma && stockView) {
    for (const [key, value] of Object.entries(sheet.shawarma)) {
      const savedValue = (stockView.shawarmaSold as unknown as Record<string, number | null | undefined>)[key] ?? 0;
      if (value !== savedValue) diffs.push(`Shawarma ${SHAWARMA_LABEL[key] ?? key}: sheet ${value}, saved ${savedValue}`);
    }
  }

  if (sheet.closingCash !== null && saved.closingCash !== null && !near(sheet.closingCash, saved.closingCash)) {
    const flipped = near(sheet.closingCash, -saved.closingCash) ? " (opposite sign)" : "";
    diffs.push(`Closing cash: sheet ${rupees(sheet.closingCash)}, saved ${rupees(saved.closingCash)}${flipped}`);
  }

  diffs.push(`Saved total revenue: ${rupees(saved.totalRevenue)} (online sales aren't on the sheet, so they aren't compared)`);
  return diffs.length === 1 ? ["✅ Everything on the sheet matches what's saved.", diffs[0]] : diffs.map((d) => `• ${d}`);
}

// ── Sales screenshots ──────────────────────────────────────────────────────

const PLATFORM_LABEL: Record<SalesPlatform, string> = { phonepe: "UPI (PhonePe)", zomato: "Zomato", swiggy: "Swiggy" };
const PLATFORM_FIELD: Record<SalesPlatform, "upi" | "zomato" | "swiggy"> = { phonepe: "upi", zomato: "zomato", swiggy: "swiggy" };

async function readScreenshot(chatId: number, draft: Draft, fileId: string): Promise<void> {
  await sendTyping(chatId);
  const { data } = await downloadFile(fileId);
  const image = await sharp(data).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  const reading = await readSalesScreenshot(image.toString("base64"), "image/jpeg");

  if (!reading.platform) {
    await sendMessage(chatId, "That doesn't look like a PhonePe Business, Zomato or Swiggy screen. To start over with a new sheet, send /cancel first.");
    return;
  }
  const label = PLATFORM_LABEL[reading.platform];
  if (reading.amount === null) {
    await sendMessage(chatId, `I can see it's ${label}, but I can't read the amount. Type it instead, e.g. <code>${PLATFORM_FIELD[reading.platform]} 3200</code>.`);
    return;
  }
  if (reading.multiDay) {
    await sendMessage(chatId, `This ${label} screen covers more than one day. Pick only ${esc(dayLabel(draft.date))} and send it again.`);
    return;
  }
  if (reading.date && reading.date !== draft.date) {
    await sendMessage(chatId, `This ${label} screen is for ${esc(dayLabel(reading.date))}, but the closing is for ${esc(dayLabel(draft.date))}. Pick ${esc(dayLabel(draft.date))} and send it again.`);
    return;
  }

  const field = PLATFORM_FIELD[reading.platform];
  const updated = await updateDraft(chatId, (d) => {
    d[field] = reading.amount;
  });
  if (!updated) return;
  const dateNote = reading.date ? "" : ` I couldn't see a date on it — make sure it's for ${dayLabel(draft.date)}.`;
  const missing = (["upi", "zomato", "swiggy"] as const).filter((f) => updated[f] === null);
  if (missing.length === 0 || problems(updated).length === 0) {
    await sendMessage(chatId, `✅ ${label}: ${rupees(reading.amount)}.${esc(dateNote)}`);
    await showSummary(chatId, updated);
  } else {
    const names = missing.map((f) => ({ upi: "PhonePe", zomato: "Zomato", swiggy: "Swiggy" })[f]).join(", ");
    await sendMessage(chatId, `✅ ${label}: ${rupees(reading.amount)}.${esc(dateNote)}\nStill needed: ${names}.`);
  }
}

// ── Text commands ──────────────────────────────────────────────────────────

function parseAmount(text: string | undefined): number | null {
  if (!text) return null;
  const n = Number(text.replace(/[₹,]/g, "").replace(/\/-?$/, "").replace(/^−/, "-"));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function findCategory(draft: Draft, words: string): { id: string; name: string } | null {
  const needle = words.trim().toLowerCase();
  if (!needle) return null;
  return (
    draft.categories.find((c) => c.name.toLowerCase() === needle) ??
    draft.categories.find((c) => c.name.toLowerCase().startsWith(needle)) ??
    draft.categories.find((c) => c.name.toLowerCase().includes(needle)) ??
    null
  );
}

/** Applies one edit command to the draft. Returns an error message, or null when applied. */
function applyEdit(draft: Draft, text: string): string | null | "unknown" {
  const parts = text.trim().split(/\s+/);
  const cmd = parts[0].toLowerCase();
  const indexOf = (raw: string | undefined) => {
    const i = Number(raw) - 1;
    return Number.isInteger(i) && i >= 0 && i < draft.expenses.length ? i : null;
  };

  if (cmd === "upi" || cmd === "phonepe" || cmd === "zomato" || cmd === "swiggy") {
    const n = parseAmount(parts[1]);
    if (n === null || n < 0) return `Type a number, e.g. <code>${cmd} 3200</code>.`;
    draft[cmd === "phonepe" ? "upi" : cmd] = n;
    return null;
  }
  if (cmd === "closing") {
    const n = parseAmount(parts[1]);
    if (n === null) return "Type a number, e.g. <code>closing 300</code> or <code>closing -300</code>.";
    draft.closingCash = n;
    return null;
  }
  if (cmd === "juice") {
    const revenue = parseAmount(parts[1]);
    const collected = parseAmount(parts[2] ?? "0");
    if (revenue === null || collected === null || revenue < 0 || collected < 0 || collected > revenue) {
      return "Type revenue then cash taken, e.g. <code>juice 807 807</code>. Cash taken can't be more than revenue.";
    }
    draft.juiceLab = revenue === 0 ? null : { revenue, collected };
    return null;
  }
  if (cmd === "pigmi") {
    const n = parseAmount(parts[1]);
    if (n === null || n < 0) return "Type a number, e.g. <code>pigmi 500</code>.";
    draft.deposits = draft.deposits.filter((d) => d.type !== "pigmi");
    if (n > 0) draft.deposits.push({ type: "pigmi", typeLabel: "Pigmi", amount: n, remarks: "" });
    return null;
  }
  if (cmd === "edit") {
    const i = indexOf(parts[1]);
    const n = parseAmount(parts[2]);
    if (i === null || n === null || n <= 0) return "Type the expense number and the amount, e.g. <code>edit 3 250</code>.";
    draft.expenses[i].amount = n;
    return null;
  }
  if (cmd === "cat") {
    const i = indexOf(parts[1]);
    const cat = findCategory(draft, parts.slice(2).join(" "));
    if (i === null) return "Type the expense number and a category, e.g. <code>cat 3 Vegetables</code>.";
    if (!cat) return `No category like "${esc(parts.slice(2).join(" "))}". Categories: ${draft.categories.map((c) => esc(c.name)).join(", ")}.`;
    draft.expenses[i].categoryId = cat.id;
    draft.expenses[i].categoryName = cat.name;
    return null;
  }
  if (cmd === "remove") {
    const i = indexOf(parts[1]);
    if (i === null) return "Type the expense number, e.g. <code>remove 3</code>.";
    draft.expenses.splice(i, 1);
    return null;
  }
  if (cmd === "add") {
    const amountAt = parts.findIndex((p, idx) => idx > 0 && parseAmount(p) !== null);
    if (amountAt < 2) return "Type a category, the amount, and an optional note, e.g. <code>add Oil 180 Anees</code>.";
    const cat = findCategory(draft, parts.slice(1, amountAt).join(" "));
    const n = parseAmount(parts[amountAt]);
    if (!cat) return `No category like "${esc(parts.slice(1, amountAt).join(" "))}". Categories: ${draft.categories.map((c) => esc(c.name)).join(", ")}.`;
    if (n === null || n <= 0) return "The amount must be more than 0.";
    const note = parts.slice(amountAt + 1).join(" ");
    draft.expenses.push({ label: note || cat.name, categoryId: cat.id, categoryName: cat.name, amount: n, remarks: note });
    return null;
  }
  if (cmd === "note") {
    const i = indexOf(parts[1]);
    if (i === null) return "Type the expense number and the note, e.g. <code>note 3 Onion</code>.";
    draft.expenses[i].remarks = parts.slice(2).join(" ").slice(0, 200);
    return null;
  }
  if (cmd === "shawarma") {
    const key = ({ khubbusroll: "khubbusRoll", khubbusplate: "khubbusPlate", rumaliroll: "rumaliRoll", rumaliplate: "rumaliPlate" } as Record<string, string>)[
      parts.slice(1, -1).join("").toLowerCase().replace(/[^a-z]/g, "")
    ];
    const n = parseAmount(parts[parts.length - 1]);
    if (!key || n === null || n < 0) return "Type e.g. <code>shawarma khubbus roll 45</code>.";
    draft.shawarma = { ...(draft.shawarma ?? {}), [key]: n };
    return null;
  }
  return applyStockEdit(draft, text);
}

/**
 * Splits a message into short commands: by line, comma, semicolon or "and",
 * and before each sales / cash keyword, so "upi 8938 zomato 363 swiggy 2543"
 * becomes three commands.
 */
function splitCommands(text: string): string[] {
  return text
    .split(/[\n,;]+|\s+and\s+/i)
    .flatMap((part) => part.split(/\s+(?=(?:upi|phonepe|zomato|swiggy|closing|pigmi|juice)\b)/i))
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * Stock fixes in plain words: "tandoori opening 3", "change Tandoori opening to 3",
 * "tikka order 1" (chickens, like the sheet → 8 pieces), "alfaham closing 4½",
 * "boneless clear". Returns "unknown" when the text names no stock item + column.
 */
function applyStockEdit(draft: Draft, text: string): string | null | "unknown" {
  const items = draft.stockItems?.length ? draft.stockItems : draft.stock.map((r) => ({ id: r.itemId, name: r.itemName }));
  const textKey = stockKey(text);
  // Longest name first, so "Tandoori Kebab" wins over "Tandoori".
  const item = [...items].sort((a, b) => stockKey(b.name).length - stockKey(a.name).length).find((i) => textKey.includes(stockKey(i.name)));
  if (!item) return "unknown";

  const lower = text.toLowerCase();
  const clear = /\b(clear|blank|empty|remove|delete)\b/.test(lower);
  const field = /\bopen(ing)?\b/.test(lower) ? "opening" : /\bclos(e|ing)\b/.test(lower) ? "closing" : /\border(ed)?\b/.test(lower) ? "order" : null;
  if (!field && !clear) return `Say which column for ${esc(item.name)}: e.g. <code>${esc(item.name.toLowerCase())} opening 3</code>, <code>closing 2</code> or <code>order 1</code>.`;

  let row = draft.stock.find((r) => r.itemId === item.id);
  if (!row) {
    row = { itemId: item.id, itemName: item.name, opening: null, closing: null, order: null, orderNote: null, expectedOpening: draft.expectedOpening?.[item.id] ?? null, mismatchReason: null };
    const order = items.map((i) => i.id);
    draft.stock.push(row);
    draft.stock.sort((a, b) => order.indexOf(a.itemId) - order.indexOf(b.itemId));
  }

  if (clear && !field) {
    row.opening = row.closing = row.order = null;
    row.orderNote = null;
  } else if (field) {
    const tokens = text.match(/\d+(?:\.\d+)?(?:\s*\d+\/\d+)?[½¼¾]?|[½¼¾]/g);
    const value = clear ? null : parseQuantity(tokens?.[tokens.length - 1] ?? "");
    if (!clear && value === null) return `Type the number, e.g. <code>${esc(item.name.toLowerCase())} ${field} 3</code>.`;
    if (field === "order") {
      const perUnit = ORDER_PIECES_PER_UNIT[stockKey(item.name)];
      row.order = value !== null && perUnit ? value * perUnit : value;
      row.orderNote = value !== null && perUnit ? `${value} × ${perUnit} pieces` : null;
    } else {
      row[field] = value;
    }
  }

  const expected = row.expectedOpening;
  row.mismatchReason = expected !== null && row.opening !== null && Math.abs(expected - row.opening) > 0.001 ? STOCK_MISMATCH_REASON : null;
  if (row.opening === null && row.closing === null && row.order === null) draft.stock = draft.stock.filter((r) => r !== row);
  return null;
}

// ── Save ───────────────────────────────────────────────────────────────────

async function saveClosing(chatId: number, link: Link, fullName: string): Promise<void> {
  const draft = await getDraft(chatId);
  if (!draft) {
    await sendMessage(chatId, "There's no closing in progress. Send a photo of the sheet to start.");
    return;
  }
  if (draft.summaryMessageId) await clearButtons(chatId, draft.summaryMessageId);
  const todo = problems(draft);
  if (todo.length > 0 || draft.closingCash === null) {
    await showSummary(chatId, draft);
    return;
  }
  await sendMessage(chatId, "💾 Saving…");

  const { firestore, cleanup } = await firestoreAsStaff(link.uid);
  try {
    if (!draft.saved.expenses && draft.expenses.length > 0) {
      await addDailyClosingExpenses(
        draft.date,
        draft.expenses.map((e) => ({ categoryId: e.categoryId as string, amount: e.amount as number, remarks: e.remarks })),
        link.uid,
        fullName,
        firestore,
      );
      await updateDraft(chatId, (d) => {
        d.saved.expenses = true;
      });
    }
    for (let i = draft.saved.deposits; i < draft.deposits.length; i += 1) {
      const d = draft.deposits[i];
      await addDailyClosingDeposit(draft.date, { type: d.type, amount: d.amount as number, remarks: d.remarks }, link.uid, fullName, firestore);
      await updateDraft(chatId, (x) => {
        x.saved.deposits = i + 1;
      });
    }
    if (draft.stock.length > 0 || draft.shawarma) {
      await updateDailyClosingStock(
        draft.date,
        {
          rows: draft.stock.map((r) => ({ itemId: r.itemId, opening: r.opening, closing: r.closing, order: r.order, mismatchReason: r.mismatchReason })),
          ...(draft.shawarma ? { shawarmaSold: draft.shawarma } : {}),
        },
        firestore,
      );
    }
    await updateDailyClosingSales(
      draft.date,
      {
        upiSales: draft.upi ?? 0,
        zomatoSales: draft.zomato ?? 0,
        swiggySales: draft.swiggy ?? 0,
        juiceLabRevenue: draft.juiceLab?.revenue ?? 0,
        juiceLabCollected: draft.juiceLab?.collected ?? 0,
      },
      firestore,
    );
    const closed = await closeDailyClosing(draft.date, draft.closingCash, link.uid, fullName, firestore);
    await deleteDraft(chatId);
    console.log(`[telegram] ${fullName} saved closing ${draft.date}`);
    await sendMessage(
      chatId,
      [
        `✅ <b>${esc(dayLabel(draft.date))} is closed.</b>`,
        `Total revenue: <b>${rupees(closed.totalRevenue)}</b>`,
        `Cash sales: ${rupees(closed.cashRevenue)} · UPI (net of Juice Lab): ${rupees(closed.upiNetSales)}`,
        `Zomato ${rupees(closed.zomatoSales)} · Swiggy ${rupees(closed.swiggySales)}`,
        `Expenses: ${rupees(closed.cashExpenseTotal)} · Deposits: ${rupees(closed.depositTotal)}`,
        `Closing cash: ${rupees(closed.closingCash)}`,
        closed.closingCash !== null && closed.closingCash < 0 ? "⚠️ Closing cash is negative — tomorrow opens with a cash deficit." : "",
      ]
        .filter(Boolean)
        .join("\n"),
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[telegram] save failed for ${draft.date}:`, error);
    await sendMessage(chatId, `❌ Couldn't save: ${esc(message)}\n\nFix it and tap Save again. Anything already saved won't be added twice.`);
    const fresh = await getDraft(chatId);
    if (fresh) await showSummary(chatId, fresh);
  } finally {
    await cleanup();
  }
}

// ── Plain-words corrections (AI) ───────────────────────────────────────────

/** The draft as plain text, for the AI to work out which line a correction means. */
function closingContext(draft: Draft): string {
  const lines = [`Date: ${draft.date}`];
  draft.expenses.forEach((e, i) => lines.push(`Expense ${i + 1}: ${e.categoryName ?? "no category"}${e.remarks ? ` (${e.remarks})` : ""} ₹${e.amount ?? "?"}`));
  for (const d of draft.deposits) lines.push(`${d.typeLabel} deposit ₹${d.amount ?? "?"}`);
  lines.push(`Juice Lab: ${draft.juiceLab ? `revenue ₹${draft.juiceLab.revenue}, cash taken ₹${draft.juiceLab.collected}` : "none"}`);
  for (const r of draft.stock) lines.push(`Stock ${r.itemName}: opening ${r.opening ?? "-"}, closing ${r.closing ?? "-"}, order ${r.order ?? "-"}`);
  if (draft.shawarma) lines.push(`Shawarma: ${Object.entries(draft.shawarma).map(([k, v]) => `${k} ${v}`).join(", ")}`);
  lines.push(`UPI ${draft.upi ?? "missing"}, Zomato ${draft.zomato ?? "missing"}, Swiggy ${draft.swiggy ?? "missing"}, closing cash ${draft.closingCash ?? "missing"}`);
  return lines.join("\n");
}

/** One AI action → the matching typed command, so it goes through the same checks. */
function opToCommand(op: ClosingOp): string {
  switch (op.op) {
    case "set_sales": return `${op.platform} ${op.amount}`;
    case "set_closing_cash": return `closing ${op.amount}`;
    case "set_juice": return `juice ${op.revenue} ${op.collected}`;
    case "set_pigmi": return `pigmi ${op.amount}`;
    case "set_expense_amount": return `edit ${op.index} ${op.amount}`;
    case "set_expense_category": return `cat ${op.index} ${op.category}`;
    case "set_expense_note": return `note ${op.index} ${op.note}`;
    case "remove_expense": return `remove ${op.index}`;
    case "add_expense": return `add ${op.category} ${op.amount}${op.note ? ` ${op.note}` : ""}`;
    case "set_stock": return `${op.item} ${op.field} ${op.value}`;
    case "clear_stock": return `${op.item} clear`;
    case "set_shawarma": return `shawarma ${op.key} ${op.value}`;
  }
}

/** Applies the AI's corrections to the draft; removals last (highest number first) so numbers don't shift. */
async function applyClosingOps(chatId: number, ops: ClosingOp[]): Promise<void> {
  const ordered = [
    ...ops.filter((o) => o.op !== "remove_expense"),
    ...ops.filter((o): o is Extract<ClosingOp, { op: "remove_expense" }> => o.op === "remove_expense").sort((a, b) => b.index - a.index),
  ];
  const done: string[] = [];
  const failed: string[] = [];
  const updated = await updateDraft(chatId, (d) => {
    for (const op of ordered) {
      const command = opToCommand(op);
      const result = applyEdit(d, command);
      if (result === null) done.push(command);
      else failed.push(`${command} — ${result === "unknown" ? "not understood" : result}`);
    }
  });
  if (!updated) return;
  const lines: string[] = [];
  if (done.length) lines.push("✏️ Changed:", ...done.map((c) => `• <code>${esc(c)}</code>`));
  if (failed.length) lines.push("Couldn't change:", ...failed.map((f) => `• ${f}`));
  if (lines.length) await sendMessage(chatId, lines.join("\n"));
  if (done.length) await showSummary(chatId, updated);
}

// ── Recording an expense (Quick entry) ─────────────────────────────────────

const ENTRIES = "telegram_entries"; // {chatId} → PendingEntry
const ENTRY_WINDOW_MS = 10 * 60 * 1000;

interface PendingEntry {
  uid: string;
  createdAt: number;
  amount: number | null;
  date: string;
  time: string;
  accountId: string | null;
  payee: string;
  categoryId: string | null;
  paymentMethod: FinancePaymentMethod | null;
  referenceNumber: string;
  notes: string;
  failedPayment: boolean;
  aiExtracted: AIExtractedPayment;
  matchedPayeeRuleId: string | null;
  duplicates: Array<{ date: string; time: string; amount: number; description: string }>;
  accounts: Array<{ id: string; name: string }>;
  categories: Array<{ id: string; name: string }>;
  messageId: number | null;
}

/** Caption that marks a photo as a receipt / payment to record: "entry", "expense", "receipt", "bill", "paid". */
function wantsEntry(caption: string | undefined): boolean {
  return /^\s*\/?(entry|expense|receipt|bill|payment|paid)\b/i.test(caption ?? "");
}

const nowIstTime = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(11, 16);
const byName = <T extends { name: string }>(list: T[], name: string | null): T | null => {
  const needle = name?.trim().toLowerCase();
  if (!needle) return null;
  return list.find((x) => x.name.toLowerCase() === needle) ?? list.find((x) => x.name.toLowerCase().includes(needle) || needle.includes(x.name.toLowerCase())) ?? null;
};

async function getEntry(chatId: number): Promise<PendingEntry | null> {
  const snap = await db().collection(ENTRIES).doc(String(chatId)).get();
  return snap.exists ? (snap.data() as PendingEntry) : null;
}

const entryProblems = (e: PendingEntry): string[] =>
  [
    e.amount === null || e.amount <= 0 ? "Amount is missing — say e.g. \"amount 3240\"" : null,
    !e.categoryId ? `Pick a category — say e.g. "category ${e.categories[0]?.name ?? "Vegetables"}"` : null,
    !e.accountId ? `Which account was it paid from? Say e.g. "from ${e.accounts[0]?.name ?? "Cash"}"` : null,
    e.failedPayment ? "This payment shows as FAILED — it can't be recorded" : null,
  ].filter((p): p is string => p !== null);

function entryContext(e: PendingEntry): string {
  const cat = e.categories.find((c) => c.id === e.categoryId)?.name ?? "not picked";
  const acc = e.accounts.find((a) => a.id === e.accountId)?.name ?? "not picked";
  return `Amount ₹${e.amount ?? "?"}, paid to ${e.payee || "?"}, category ${cat}, from account ${acc}, method ${e.paymentMethod ?? "?"}, date ${e.date} ${e.time}, notes ${e.notes || "-"}`;
}

async function showEntry(chatId: number, e: PendingEntry): Promise<void> {
  if (e.messageId) await clearButtons(chatId, e.messageId);
  const cat = e.categories.find((c) => c.id === e.categoryId)?.name;
  const acc = e.accounts.find((a) => a.id === e.accountId)?.name;
  const lines = [
    "💳 <b>New expense</b> (Quick entry)",
    `Amount: <b>${e.amount === null ? "⚠️ missing" : rupees(e.amount)}</b>`,
    `Paid to: ${e.payee ? esc(e.payee) : "—"}`,
    `Category: ${cat ? esc(cat) : "⚠️ not picked"}`,
    `From account: ${acc ? esc(acc) : "⚠️ not picked"}`,
    `Method: ${e.paymentMethod ? esc(e.paymentMethod.replace("_", " ").toUpperCase()) : "—"}${e.referenceNumber ? ` · Ref ${esc(e.referenceNumber)}` : ""}`,
    `Date: ${esc(dayLabel(e.date))}, ${esc(e.time)}`,
  ];
  if (e.notes) lines.push(`Note: ${esc(e.notes)}`);
  if (e.duplicates.length) {
    lines.push("", "⚠️ <b>Possible duplicate</b> — already recorded:");
    for (const d of e.duplicates.slice(0, 3)) lines.push(`• ${esc(dayLabel(d.date))} ${esc(d.time)} · ${rupees(d.amount)} · ${esc(d.description)}`);
  }
  const todo = entryProblems(e);
  if (todo.length) lines.push("", "<b>Still needed</b>", ...todo.map((t) => `• ${esc(t)}`));
  lines.push("", "Change anything by just saying it, e.g. \"from cash\", \"category oil\", \"it was yesterday\".");
  const keyboard: InlineKeyboard = todo.length
    ? [[{ text: "Cancel", callback_data: "entry_cancel" }]]
    : [[{ text: e.duplicates.length ? "✅ Save anyway" : "✅ Save entry", callback_data: "entry_save" }], [{ text: "Cancel", callback_data: "entry_cancel" }]];
  const sent = await sendMessage(chatId, lines.join("\n"), keyboard);
  await db().collection(ENTRIES).doc(String(chatId)).set({ ...e, messageId: sent.message_id });
}

async function duplicatesFor(amount: number | null, date: string, ref: string | null, firestore: Parameters<typeof findDuplicateCandidates>[3]) {
  if (!amount) return [];
  const found = await findDuplicateCandidates(amount, date, ref, firestore);
  return found.map((d) => ({ date: d.date, time: d.time, amount: d.amount, description: d.description }));
}

/** Receipt / payment screenshot → the same reader as the app's Quick entry. */
async function startEntryFromPhoto(chatId: number, link: Link, fullName: string, fileId: string): Promise<void> {
  await sendMessage(chatId, "💳 Reading the payment… a few seconds.");
  await sendTyping(chatId);
  const { data } = await downloadFile(fileId);
  const image = await sharp(data).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  const { firestore, cleanup } = await firestoreAsStaff(link.uid);
  try {
    const r = await analyzeQuickEntryScreenshot({ base64Data: image.toString("base64"), mimeType: "image/jpeg", userId: link.uid, userName: fullName }, firestore);
    const x = r.extracted;
    if (r.aiError && !x.amount) await sendMessage(chatId, `⚠️ ${esc(r.aiError)} You can still type the details.`);
    const entry: PendingEntry = {
      uid: link.uid,
      createdAt: Date.now(),
      amount: x.amount,
      date: x.date ?? istDateKey(),
      time: x.time ?? nowIstTime(),
      accountId: r.defaultAccountId,
      payee: x.payee ?? "",
      categoryId: r.matchedCategoryId,
      paymentMethod: x.paymentMethod,
      referenceNumber: x.referenceNumber ?? "",
      notes: "",
      failedPayment: x.status === "failed",
      aiExtracted: x,
      matchedPayeeRuleId: r.matchedPayeeRuleId,
      duplicates: r.duplicates.map((d) => ({ date: d.date, time: d.time, amount: d.amount, description: d.description })),
      accounts: r.accounts.filter((a) => a.status === "active").map((a) => ({ id: a.id, name: a.name })),
      categories: r.categories.filter((c) => c.active).map((c) => ({ id: c.id, name: c.name })),
      messageId: null,
    };
    await showEntry(chatId, entry);
  } finally {
    await cleanup();
  }
}

/** "paid 3240 to Sana Bakery for khuboos by UPI" → a Quick entry to confirm. */
async function startEntryFromText(chatId: number, link: Link, fields: EntryFields, firestore: Parameters<typeof findDuplicateCandidates>[3], lists: { accounts: FinanceAccount[]; categories: Array<{ id: string; name: string }> }): Promise<void> {
  const accounts = lists.accounts.filter((a) => a.status === "active");
  const rule = fields.payee ? await matchPayeeRule(fields.payee, firestore) : null;
  const category = rule ? lists.categories.find((c) => c.id === rule.categoryId) ?? null : byName(lists.categories, fields.category);
  const account = byName(accounts, fields.account) ?? (fields.paymentMethod === "cash" ? byName(accounts, "cash") : null) ?? pickDefaultAccount(lists.accounts);
  const date = fields.date ?? istDateKey();
  const entry: PendingEntry = {
    uid: link.uid,
    createdAt: Date.now(),
    amount: fields.amount,
    date,
    time: fields.time ?? nowIstTime(),
    accountId: account?.id ?? null,
    payee: fields.payee ?? "",
    categoryId: category?.id ?? null,
    paymentMethod: fields.paymentMethod,
    referenceNumber: fields.referenceNumber ?? "",
    notes: [fields.notes, "via Telegram"].filter(Boolean).join(" · "),
    failedPayment: false,
    aiExtracted: {
      ...EMPTY_AI_EXTRACTION,
      amount: fields.amount,
      date,
      time: fields.time,
      paymentMethod: fields.paymentMethod,
      payee: fields.payee,
      referenceNumber: fields.referenceNumber,
      notes: fields.notes,
      suggestedCategory: fields.category,
      readable: true,
      confidence: 1,
    },
    matchedPayeeRuleId: rule?.id ?? null,
    duplicates: await duplicatesFor(fields.amount, date, fields.referenceNumber, firestore),
    accounts: accounts.map((a) => ({ id: a.id, name: a.name })),
    categories: lists.categories,
    messageId: null,
  };
  await showEntry(chatId, entry);
}

async function editEntry(chatId: number, entry: PendingEntry, fields: EntryFields, firestore: Parameters<typeof findDuplicateCandidates>[3]): Promise<void> {
  const changed: string[] = [];
  if (fields.amount !== null) { entry.amount = fields.amount; changed.push(`amount ${rupees(fields.amount)}`); }
  if (fields.payee) { entry.payee = fields.payee; changed.push(`paid to ${fields.payee}`); }
  if (fields.category) {
    const c = byName(entry.categories, fields.category);
    if (c) { entry.categoryId = c.id; changed.push(`category ${c.name}`); } else changed.push(`⚠️ no category like "${fields.category}"`);
  }
  if (fields.account) {
    const a = byName(entry.accounts, fields.account);
    if (a) { entry.accountId = a.id; changed.push(`from ${a.name}`); } else changed.push(`⚠️ no account like "${fields.account}"`);
  }
  if (fields.paymentMethod) { entry.paymentMethod = fields.paymentMethod; changed.push(`method ${fields.paymentMethod}`); }
  if (fields.date) { entry.date = fields.date; changed.push(`date ${dayLabel(fields.date)}`); }
  if (fields.time) { entry.time = fields.time; changed.push(`time ${fields.time}`); }
  if (fields.notes) { entry.notes = fields.notes; changed.push("note"); }
  if (fields.referenceNumber) { entry.referenceNumber = fields.referenceNumber; changed.push(`ref ${fields.referenceNumber}`); }
  if (!changed.length) {
    await sendMessage(chatId, "I didn't catch what to change. Say e.g. \"from cash\", \"category oil\" or \"amount 300\".");
    return;
  }
  if (fields.amount !== null || fields.date) entry.duplicates = await duplicatesFor(entry.amount, entry.date, entry.referenceNumber || null, firestore);
  await sendMessage(chatId, `✏️ Changed: ${esc(changed.join(", "))}`);
  await showEntry(chatId, entry);
}

async function saveEntry(chatId: number, link: Link, fullName: string): Promise<void> {
  const entry = await getEntry(chatId);
  if (!entry) {
    await sendMessage(chatId, "There's no expense waiting to be saved.");
    return;
  }
  if (entry.messageId) await clearButtons(chatId, entry.messageId);
  if (entryProblems(entry).length) {
    await showEntry(chatId, entry);
    return;
  }
  const { firestore, cleanup } = await firestoreAsStaff(link.uid);
  try {
    const { transaction } = await saveQuickEntryTransaction(
      {
        amount: entry.amount as number,
        date: entry.date,
        time: entry.time,
        accountId: entry.accountId as string,
        payee: entry.payee,
        categoryId: entry.categoryId as string,
        paymentMethod: entry.paymentMethod,
        referenceNumber: entry.referenceNumber,
        notes: entry.notes,
        aiExtracted: entry.aiExtracted,
        matchedPayeeRuleId: entry.matchedPayeeRuleId,
        duplicateOverridden: entry.duplicates.length > 0,
      },
      link.uid,
      fullName,
      firestore,
    );
    await db().collection(ENTRIES).doc(String(chatId)).delete();
    await sendMessage(
      chatId,
      `✅ Saved: ${esc(transaction.description)} — ${rupees(transaction.amount)} from ${esc(transaction.fromAccountName ?? "")} (${esc(transaction.categoryName ?? "")}), ${esc(dayLabel(transaction.date))}.`,
    );
  } catch (error) {
    await sendMessage(chatId, `❌ Couldn't save: ${esc(error instanceof Error ? error.message : String(error))}`);
    await showEntry(chatId, entry);
  } finally {
    await cleanup();
  }
}

async function cancelEntry(chatId: number, entry: PendingEntry): Promise<void> {
  if (entry.messageId) await clearButtons(chatId, entry.messageId);
  await db().collection(ENTRIES).doc(String(chatId)).delete();
  await sendMessage(chatId, "Expense cancelled. Nothing was saved.");
}

/** Free text that isn't a typed command: let the AI work out what they mean. */
async function handleFreeText(chatId: number, link: Link, perms: Permissions, text: string, draft: Draft | null, entry: PendingEntry | null): Promise<void> {
  await sendTyping(chatId);
  const { firestore, cleanup } = await firestoreAsStaff(link.uid);
  try {
    const [accounts, categories] = await Promise.all([getFinanceAccounts({}, firestore), draft ? Promise.resolve(null) : getExpenseCategories({}, firestore)]);
    const categoryList = draft?.categories ?? (categories ?? []).filter((c) => c.active).map((c) => ({ id: c.id, name: c.name }));
    const stockItems = draft?.stockItems?.map((i) => i.name) ?? draft?.stock.map((r) => r.itemName) ?? [];
    let intent: Awaited<ReturnType<typeof interpretBotMessage>>;
    try {
      intent = await interpretBotMessage(text, {
      today: istDateKey(),
      closing: draft ? closingContext(draft) : null,
      entry: entry ? entryContext(entry) : null,
      expenseCategories: (entry?.categories ?? categoryList).map((c) => c.name),
      accounts: accounts.filter((a) => a.status === "active").map((a) => a.name),
      stockItems,
      });
    } catch (error) {
      console.error("[telegram] AI interpreter failed:", error);
      await sendMessage(
        chatId,
        "The AI is busy right now, so I couldn't follow that. Try again in a minute, or use the short forms: <code>upi 5400 zomato 3200 swiggy 2100</code> · <code>closing 450</code> · <code>tandoori opening 3</code>. Type /help for more.",
      );
      return;
    }

    if (intent.intent === "entry_edit" && entry && intent.entry) {
      await editEntry(chatId, entry, intent.entry, firestore);
    } else if (intent.intent === "closing_edit" && intent.closingOps.length) {
      if (!draft) await sendMessage(chatId, "There's no Daily Closing open. Send the sheet photo to start one.");
      else if (!can(perms, "dailyClosing", "write")) await sendMessage(chatId, "Your Dajaj role can't change the Daily Closing.");
      else await applyClosingOps(chatId, intent.closingOps);
    } else if (intent.intent === "new_entry" && intent.entry) {
      if (!can(perms, "quickEntry", "write")) await sendMessage(chatId, "Your Dajaj role can't record expenses (Quick entry).");
      else if (entry) await sendMessage(chatId, "Save or cancel the expense above first, then send the next one.");
      else await startEntryFromText(chatId, link, intent.entry, firestore, { accounts, categories: categoryList });
    } else {
      await sendMessage(chatId, `${intent.note ? `${esc(intent.note)}\n\n` : ""}I can fix the Daily Closing or record an expense. Type /help to see examples.`);
    }
  } finally {
    await cleanup();
  }
}

// ── Entry point ────────────────────────────────────────────────────────────

/** Records the update id; false if this update was already handled (Telegram retried it). */
async function firstTimeSeen(updateId: number): Promise<boolean> {
  try {
    await db().collection(SEEN).doc(String(updateId)).create({ at: Date.now() });
    return true;
  } catch {
    return false;
  }
}

/** Checks the sender is a linked, active staff member. What they may do is checked per action (Daily Closing / Quick entry). */
async function authorize(chatId: number, telegramUserId: number): Promise<{ link: Link; fullName: string; perms: Permissions } | null> {
  const link = await getLink(telegramUserId);
  if (!link) {
    await sendMessage(chatId, "This bot is for Dajaj staff. Ask the owner to send you a link from Staff &amp; Roles on dajaj.in.");
    return null;
  }
  const access = await getStaffAccess(link.uid);
  if (!access) {
    await sendMessage(chatId, "Your Dajaj access is paused or removed, so I can't do anything for you.");
    return null;
  }
  if (!can(access.perms, "dailyClosing", "write") && !can(access.perms, "quickEntry", "write")) {
    await sendMessage(chatId, "Your Dajaj role can't fill the Daily Closing or record expenses. Ask the owner to change your role.");
    return null;
  }
  return { link, fullName: access.fullName, perms: access.perms };
}

async function handleMessage(message: TelegramMessage): Promise<void> {
  const chatId = message.chat.id;
  const from = message.from;
  if (!from) return;
  if (message.chat.type !== "private") {
    await sendMessage(chatId, "Please message me directly, not in a group.");
    return;
  }

  const text = (message.text ?? "").trim();
  const startMatch = /^\/start(?:\s+(\S+))?$/.exec(text);
  if (startMatch?.[1]) {
    await linkFromCode(message, startMatch[1]);
    return;
  }

  const who = await authorize(chatId, from.id);
  if (!who) return;
  const { link, fullName, perms } = who;
  const canClose = can(perms, "dailyClosing", "write");
  const canEntry = can(perms, "quickEntry", "write");

  const fileId = imageFileId(message);
  if (fileId) {
    if (wantsEntry(message.caption) || (link.entryUntil ?? 0) > Date.now()) {
      if (link.entryUntil) await db().collection(LINKS).doc(String(from.id)).update({ entryUntil: null });
      if (!canEntry) await sendMessage(chatId, "Your Dajaj role can't record expenses (Quick entry).");
      else if (await getEntry(chatId)) await sendMessage(chatId, "Save or cancel the expense above first, then send the next one.");
      else await startEntryFromPhoto(chatId, link, fullName, fileId);
      return;
    }
    if (!canClose) {
      await sendMessage(chatId, "To record a payment, send the photo with the caption <code>entry</code>.");
      return;
    }
    if (wantsCheck(message.caption) || (link.checkUntil ?? 0) > Date.now()) {
      if (link.checkUntil) await db().collection(LINKS).doc(String(from.id)).update({ checkUntil: null });
      await checkSheet(chatId, link, fileId);
      return;
    }
    const draft = await getDraft(chatId);
    if (!draft || draft.uid !== link.uid) await startFromSheet(chatId, link, fullName, fileId);
    else await readScreenshot(chatId, draft, fileId);
    return;
  }

  const lower = text.toLowerCase();
  if (lower === "/start" || lower === "/help" || lower === "help") {
    await sendMessage(chatId, HELP);
    return;
  }
  if (lower === "/check" || lower === "check") {
    await db().collection(LINKS).doc(String(from.id)).update({ checkUntil: Date.now() + CHECK_WINDOW_MS });
    await sendMessage(chatId, "🔍 Check only: send the sheet photo now. I'll read it and change nothing.");
    return;
  }
  if (lower === "/entry" || lower === "entry") {
    await db().collection(LINKS).doc(String(from.id)).update({ entryUntil: Date.now() + ENTRY_WINDOW_MS });
    await sendMessage(chatId, "💳 Send the receipt or payment screenshot now — or just type it, e.g. <i>paid 3240 to Sana Bakery for khuboos by UPI</i>.");
    return;
  }
  if (lower === "/unlink") {
    await db().collection(LINKS).doc(String(from.id)).delete();
    await deleteDraft(chatId);
    await sendMessage(chatId, "Disconnected. Ask the owner for a new link to use the bot again.");
    return;
  }
  if (lower === "/status") {
    const { firestore, cleanup } = await firestoreAsStaff(link.uid);
    try {
      const target = await getDailyClosingWorkTarget(firestore);
      const last = target.latestLockedDate ? `Last closed day: ${dayLabel(target.latestLockedDate)}.` : "No day has been closed yet.";
      await sendMessage(chatId, `${esc(last)}\nNext day to close: <b>${esc(dayLabel(target.workDate))}</b>.`);
    } finally {
      await cleanup();
    }
    return;
  }

  const [draft, entry] = await Promise.all([getDraft(chatId), getEntry(chatId)]);
  if (lower === "/cancel" || lower === "cancel") {
    // The expense is the newer, smaller thing — cancel it first.
    if (entry) await cancelEntry(chatId, entry);
    else if (draft) await cancelDraft(chatId, draft);
    else await sendMessage(chatId, "Nothing to cancel.");
    return;
  }
  if (lower === "/summary" || lower === "summary") {
    if (draft) await showSummary(chatId, draft);
    else await sendMessage(chatId, "There's no Daily Closing open. Send the sheet photo to start one.");
    return;
  }
  if (!text) return;
  // An expense waiting for confirmation, or no closing open: plain words go to the AI.
  if (entry || !draft || !canClose) {
    await handleFreeText(chatId, link, perms, text, draft && canClose ? draft : null, entry);
    return;
  }

  // One message can hold several short commands ("upi 8938 zomato 363 swiggy 2543").
  // All of them apply, or none do and the whole message goes to the AI.
  const outcome: { result: string | null } = { result: "unknown" };
  const updated = await updateDraft(chatId, (d) => {
    const copy = structuredClone(d);
    for (const command of splitCommands(text)) {
      const r = applyEdit(copy, command);
      if (r !== null) {
        outcome.result = r;
        return;
      }
    }
    outcome.result = null;
    Object.assign(d, copy);
  });
  const result = outcome.result;
  if (result === "unknown") {
    await handleFreeText(chatId, link, perms, text, updated ?? draft, null);
    return;
  }
  if (result) {
    await sendMessage(chatId, result);
    return;
  }
  if (updated) await showSummary(chatId, updated);
}

async function cancelDraft(chatId: number, draft: Draft): Promise<void> {
  if (draft.summaryMessageId) await clearButtons(chatId, draft.summaryMessageId);
  await deleteDraft(chatId);
  const partial = draft.saved.expenses || draft.saved.deposits > 0;
  await sendMessage(
    chatId,
    partial
      ? `Cancelled. Some lines were already saved to ${esc(dayLabel(draft.date))} before an error; finish that day on the website.`
      : "Cancelled. Nothing was saved.",
  );
}

async function handleCallback(query: TelegramCallbackQuery): Promise<void> {
  const chatId = query.message?.chat.id;
  await answerCallback(query.id);
  if (!chatId) return;
  const who = await authorize(chatId, query.from.id);
  if (!who) return;
  if (query.data === "entry_save") {
    await saveEntry(chatId, who.link, who.fullName);
  } else if (query.data === "entry_cancel") {
    const entry = await getEntry(chatId);
    if (entry) await cancelEntry(chatId, entry);
    else if (query.message) await clearButtons(chatId, query.message.message_id);
  } else if (query.data === "save") {
    if (!can(who.perms, "dailyClosing", "write")) await sendMessage(chatId, "Your Dajaj role can't save the Daily Closing.");
    else await saveClosing(chatId, who.link, who.fullName);
  } else if (query.data === "cancel") {
    const draft = await getDraft(chatId);
    if (draft) await cancelDraft(chatId, draft);
    else if (query.message) await clearButtons(chatId, query.message.message_id);
  }
}

/** Handles one webhook update. Never throws: errors are told to the user and logged. */
export async function handleTelegramUpdate(update: TelegramUpdate): Promise<void> {
  if (!(await firstTimeSeen(update.update_id))) return;
  const chatId = update.message?.chat.id ?? update.callback_query?.message?.chat.id;
  try {
    if (update.message) await handleMessage(update.message);
    else if (update.callback_query) await handleCallback(update.callback_query);
  } catch (error) {
    console.error("[telegram] update failed:", error);
    if (chatId) {
      const message = error instanceof Error ? error.message : String(error);
      await sendMessage(chatId, `❌ Something went wrong: ${esc(message)}\nPlease try again.`).catch(() => undefined);
    }
  }
}
