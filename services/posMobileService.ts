import {
  collection,
  doc,
  getDocs,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  where,
  type Firestore,
} from "firebase/firestore";
import { buildMenuTree, getMenuNodes, type MenuTreeNode } from "@/lib/menu-builder";
import type { Bill, BillItem } from "@/lib/firestore";

/**
 * Server side of the staff app's offline-first POS.
 *
 * Bills are created on the device first (with a device-generated
 * clientBillId, UUID) so billing keeps working offline. When the device is
 * back online it syncs each bill here; the bill document id IS the
 * clientBillId, so a retried sync returns the bill already created instead
 * of making a second one, and the real DAJAJ-###### number is assigned
 * exactly once, in the same transaction as the bill and its public copy.
 *
 * Every call takes the caller's per-request Firestore client, so the
 * Firestore rules (isAdminOrPosStaff) still apply.
 */

export interface SyncPosBillInput {
  clientBillId: string;
  deviceId: string;
  /** ISO time on the device when the bill was made (may be hours before sync if offline). */
  deviceCreatedAt: string;
  customer: { name: string; mobile?: string };
  items: BillItem[];
  deliveryCharge?: number;
  discount?: number;
  discountPercent?: number;
  paymentMode: "Cash" | "Card" | "UPI";
  cashCollected?: number;
}

export interface SyncedBill {
  clientBillId: string;
  billNo: string;
  publicToken: string;
  status: "issued" | "void";
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const UUIDish = /^[A-Za-z0-9-]{16,64}$/;

/** YYYY-MM-DD of a moment in India time (business day). */
export function istDateKey(d: Date): string {
  return new Date(d.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function newToken(): string {
  return globalThis.crypto.randomUUID();
}

/** Server recomputes every total from the items — the device's math is never trusted. */
export function computeBillTotals(input: Pick<SyncPosBillInput, "items" | "deliveryCharge" | "discount" | "discountPercent">) {
  const subtotal = round2(input.items.reduce((s, i) => s + i.itemTotal, 0));
  const delivery = Math.max(0, input.deliveryCharge ?? 0);
  const discount =
    input.discountPercent && input.discountPercent > 0
      ? round2((subtotal * Math.min(input.discountPercent, 100)) / 100)
      : Math.max(0, input.discount ?? 0);
  return { subtotal, delivery, discount, grandTotal: Math.max(0, round2(subtotal + delivery - discount)) };
}

function validate(input: SyncPosBillInput): void {
  if (!UUIDish.test(input.clientBillId ?? "")) throw new Error("Invalid bill id.");
  if (!Array.isArray(input.items) || input.items.length === 0) throw new Error("A bill needs at least one item.");
  for (const item of input.items) {
    const addons = (item.addons ?? []).reduce((s, a) => s + (a.price || 0), 0);
    if (!(item.qty > 0) || Math.abs(round2((item.basePrice + addons) * item.qty) - round2(item.itemTotal)) > 0.01) {
      throw new Error(`Item total doesn't add up for ${item.variant || item.name}.`);
    }
  }
  if (!["Cash", "Card", "UPI"].includes(input.paymentMode)) throw new Error("Unknown payment mode.");
  if (!input.customer?.name?.trim()) throw new Error("Customer name is required.");
}

export async function getPosMenu(db: Firestore): Promise<MenuTreeNode[]> {
  return buildMenuTree(await getMenuNodes(db));
}

/** Idempotent: first call creates the bill (+ number + public copy); retries return the same bill. */
export async function syncPosBill(db: Firestore, input: SyncPosBillInput, punchedBy: string): Promise<SyncedBill> {
  validate(input);
  const billRef = doc(db, "bills", input.clientBillId);
  const counterRef = doc(db, "counters", "bills");
  const totals = computeBillTotals(input);

  return runTransaction(db, async (tx) => {
    const existing = await tx.get(billRef);
    if (existing.exists()) {
      const b = existing.data() as Bill;
      return { clientBillId: input.clientBillId, billNo: b.billNo, publicToken: b.publicToken, status: b.status === "void" ? "void" : "issued" };
    }
    const counter = await tx.get(counterRef);
    const next = (counter.exists() ? (counter.data().current as number) || 0 : 0) + 1;
    const billNo = `DAJAJ-${String(next).padStart(6, "0")}`;
    const publicToken = newToken();
    const deviceCreatedAt = Timestamp.fromDate(new Date(input.deviceCreatedAt));

    const bill = {
      billNo,
      publicToken,
      status: "issued" as const,
      createdAt: serverTimestamp(),
      deviceCreatedAt,
      // Business day the sale happened on (India time) — an offline bill synced
      // the next morning still belongs to the day it was made.
      businessDate: istDateKey(deviceCreatedAt.toDate()),
      clientBillId: input.clientBillId,
      deviceId: input.deviceId,
      source: "app",
      customer: { name: input.customer.name.trim(), ...(input.customer.mobile ? { mobile: input.customer.mobile } : {}) },
      items: input.items,
      subtotal: totals.subtotal,
      cgst: 0,
      sgst: 0,
      ...(totals.delivery > 0 ? { deliveryCharge: totals.delivery } : {}),
      ...(totals.discount > 0 ? { discount: totals.discount } : {}),
      ...(totals.discount > 0 && input.discountPercent ? { discountPercent: Math.min(input.discountPercent, 100) } : {}),
      grandTotal: totals.grandTotal,
      paymentMode: input.paymentMode,
      ...(input.paymentMode === "UPI" && input.cashCollected ? { cashCollected: input.cashCollected } : {}),
    };
    const publicCopy: Record<string, unknown> = { ...bill };
    delete publicCopy.deviceId;

    tx.set(counterRef, { current: next }, { merge: true });
    tx.set(billRef, { ...bill, punchedBy });
    tx.set(doc(db, "public_bills", publicToken), publicCopy);
    return { clientBillId: input.clientBillId, billNo, publicToken, status: "issued" };
  });
}

/** Void a synced bill (kept for the record, out of sales). Idempotent. */
export async function voidPosBill(db: Firestore, billId: string, reason: string, voidedBy: string): Promise<void> {
  if (!reason.trim()) throw new Error("A reason is required.");
  const billRef = doc(db, "bills", billId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(billRef);
    if (!snap.exists()) throw new Error("Bill not found.");
    const bill = snap.data() as Bill;
    if (bill.status === "void") return;
    const publicRef = bill.publicToken ? doc(db, "public_bills", bill.publicToken) : null;
    const publicSnap = publicRef ? await tx.get(publicRef) : null;
    tx.update(billRef, { status: "void", voidedAt: serverTimestamp(), voidedBy, voidReason: reason.trim() });
    if (publicRef && publicSnap?.exists()) tx.update(publicRef, { status: "void" });
  });
}

/**
 * Bills for one business day (India time). Uses businessDate (set on every
 * bill since the app/POS update) and also the createdAt range for older bills
 * that don't have it; merged and newest first.
 */
export async function listPosBills(db: Firestore, dateKey: string): Promise<Array<Bill & { docId: string }>> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) throw new Error("Invalid date.");
  const start = new Date(`${dateKey}T00:00:00+05:30`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  const [byBusinessDate, byCreatedAt] = await Promise.all([
    getDocs(query(collection(db, "bills"), where("businessDate", "==", dateKey))),
    getDocs(
      query(
        collection(db, "bills"),
        where("createdAt", ">=", Timestamp.fromDate(start)),
        where("createdAt", "<", Timestamp.fromDate(end)),
        orderBy("createdAt", "desc"),
      ),
    ),
  ]);
  const byId = new Map<string, Bill & { docId: string }>();
  for (const d of byBusinessDate.docs) byId.set(d.id, { docId: d.id, ...(d.data() as Bill) });
  for (const d of byCreatedAt.docs) {
    const b = d.data() as Bill & { businessDate?: string };
    // A bill with a businessDate belongs to that day only.
    if (!b.businessDate || b.businessDate === dateKey) byId.set(d.id, { docId: d.id, ...b });
  }
  const millis = (b: Bill & { deviceCreatedAt?: Timestamp }) => (b.deviceCreatedAt ?? b.createdAt)?.toMillis?.() ?? 0;
  return Array.from(byId.values()).sort((a, b) => millis(b) - millis(a));
}

export interface PosDaySummary {
  date: string;
  billCount: number;
  voidCount: number;
  total: number;
  cash: number;
  upi: number;
  card: number;
  /** Cash part paid on UPI bills ("part paid in cash"). */
  cashOnUpiBills: number;
}

/** Totals of the day's POS bills (void bills excluded) — a reference for Daily Closing. */
export async function getPosDaySummary(db: Firestore, dateKey: string): Promise<PosDaySummary> {
  const bills = await listPosBills(db, dateKey);
  const s: PosDaySummary = { date: dateKey, billCount: 0, voidCount: 0, total: 0, cash: 0, upi: 0, card: 0, cashOnUpiBills: 0 };
  for (const b of bills) {
    if (b.status === "void") {
      s.voidCount += 1;
      continue;
    }
    s.billCount += 1;
    s.total += b.grandTotal;
    if (b.paymentMode === "Cash") s.cash += b.grandTotal;
    else if (b.paymentMode === "UPI") {
      s.upi += b.grandTotal - (b.cashCollected ?? 0);
      s.cashOnUpiBills += b.cashCollected ?? 0;
    } else if (b.paymentMode === "Card") s.card += b.grandTotal;
  }
  for (const k of ["total", "cash", "upi", "card", "cashOnUpiBills"] as const) s[k] = round2(s[k]);
  return s;
}
