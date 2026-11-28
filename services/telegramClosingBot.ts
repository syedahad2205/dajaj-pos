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
import { detectSheetTitleEdge } from "@/lib/geminiDailyClosingVision";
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
import type { CashDepositType } from "@/lib/finance";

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

<b>Change something before saving</b>
<code>upi 5400</code> · <code>zomato 3200</code> · <code>swiggy 2100</code>
<code>closing 300</code> (or <code>closing -300</code>)
<code>juice 807 807</code> — Juice Lab revenue, cash taken
<code>pigmi 500</code> (<code>pigmi 0</code> removes it)
<code>edit 3 250</code> — expense 3 amount
<code>cat 3 Vegetables</code> — expense 3 category
<code>remove 3</code> — drop expense 3
<code>add Oil 180 Anees</code> — category, amount, note
Stock numbers can be fixed on the website before saving there.

🔍 <b>Check only</b>: send a sheet photo with the caption <code>check</code> (or send /check first). I read it and change nothing — for a day that's already closed, I list what differs from dajaj.in.

/summary — show the closing again
/cancel — throw this closing away (nothing saved)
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

    const draft: Draft = {
      uid: link.uid,
      date,
      createdAt: Date.now(),
      openingCash: day.openingCash,
      sheetOpening: extraction.openingBalance,
      categories: categories.map((c) => ({ id: c.id, name: c.name })),
      ...lines,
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
  return "unknown";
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

/** Checks the sender is a linked, active staff member allowed to fill the Daily Closing. */
async function authorize(chatId: number, telegramUserId: number): Promise<{ link: Link; fullName: string } | null> {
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
  if (!can(access.perms, "dailyClosing", "write")) {
    await sendMessage(chatId, "Your Dajaj role can't fill the Daily Closing. Ask the owner to change your role.");
    return null;
  }
  return { link, fullName: access.fullName };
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
  const { link, fullName } = who;

  const fileId = imageFileId(message);
  if (fileId) {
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

  const draft = await getDraft(chatId);
  if (lower === "/cancel" || lower === "cancel") {
    if (draft) await cancelDraft(chatId, draft);
    else await sendMessage(chatId, "Nothing to cancel.");
    return;
  }
  if (!draft) {
    await sendMessage(chatId, "Send a photo of the Daily Closing &amp; Stock sheet to start. Type /help to see everything I can do.");
    return;
  }
  if (lower === "/summary" || lower === "summary") {
    await showSummary(chatId, draft);
    return;
  }

  const outcome: { result: string | null } = { result: "unknown" };
  const updated = await updateDraft(chatId, (d) => {
    outcome.result = applyEdit(d, text);
  });
  const result = outcome.result;
  if (result === "unknown") {
    await sendMessage(chatId, "I didn't understand that. Type /help to see the commands.");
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
  if (query.data === "save") {
    await saveClosing(chatId, who.link, who.fullName);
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
