/**
 * POS state on the device — persisted to MMKV on every change, so an app
 * kill, crash or dead battery never loses an open order or an unsynced bill.
 *
 *   menu    — last menu downloaded (billing works offline from this copy)
 *   orders  — open orders on this device
 *   bills   — bills made on this device (pending → synced), last 7 days kept
 *
 * Bills here are independent of who is signed in: signing out does NOT clear
 * them, so a bill made offline is never lost before it syncs.
 */
import { create } from 'zustand';
import { createSafeStorage } from '@/core/storage/safeStorage';
import { cartTotal } from '@/modules/pos/menu';
import type { BillItem, CartItem, LocalBill, MenuTreeNode, OpenOrder } from '@/modules/pos/types';

const storage = createSafeStorage({ id: 'dajaj-pos' });
const KEY = 'pos_state_v1';
const KEEP_DAYS = 7;

/** Device-local business day, YYYY-MM-DD. */
export function todayKey(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function newId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  // RFC4122-ish v4 fallback (Hermes may lack crypto.randomUUID)
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    return (ch === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

interface Persisted {
  menu: MenuTreeNode[];
  menuFetchedAt: number | null;
  orders: OpenOrder[];
  activeOrderId: string | null;
  bills: LocalBill[];
  counter: { date: string; n: number };
}

const EMPTY: Persisted = { menu: [], menuFetchedAt: null, orders: [], activeOrderId: null, bills: [], counter: { date: '', n: 0 } };

function load(): Persisted {
  try {
    const raw = storage.getString(KEY);
    return raw ? { ...EMPTY, ...(JSON.parse(raw) as Persisted) } : EMPTY;
  } catch {
    return EMPTY;
  }
}

interface PosState extends Persisted {
  setMenu: (menu: MenuTreeNode[]) => void;
  newOrder: () => string;
  selectOrder: (id: string | null) => void;
  setItems: (orderId: string, items: CartItem[]) => void;
  renameOrder: (orderId: string, label: string) => void;
  discardOrder: (orderId: string) => void;
  /** Turn an order into a pending bill (removes the order). */
  billOrder: (orderId: string, bill: Omit<LocalBill, 'clientBillId' | 'status' | 'deviceCreatedAt' | 'businessDate' | 'items' | 'subtotal' | 'orderLabel'>) => LocalBill;
  updateBill: (clientBillId: string, patch: Partial<LocalBill>) => void;
  /** Void a bill and reopen its items as a new open order. */
  reopenBill: (clientBillId: string, reason: string) => string;
}

function toBillItems(items: CartItem[]): BillItem[] {
  return items.map((i) => ({
    sku: [i.variantId, ...[...i.modifiers].map((m) => m.id).sort()].join('-'),
    name: i.name,
    variant: i.variantLabel,
    qty: i.qty,
    basePrice: i.basePrice,
    addons: i.modifiers.map((m) => ({ name: `${m.groupName}: ${m.name}`, price: m.price })),
    itemTotal: i.itemTotal,
  }));
}

function fromBillItems(items: BillItem[]): CartItem[] {
  return items.map((bi, idx) => ({
    id: `reopened-${idx}-${Date.now()}`,
    variantId: bi.sku.split('-')[0] ?? '',
    name: bi.name,
    variantLabel: bi.variant,
    basePrice: bi.basePrice,
    modifiers: bi.addons.map((a, ai) => {
      const [groupName, ...rest] = a.name.split(': ');
      return { id: `mod-${idx}-${ai}`, groupName: rest.length ? groupName : '', name: rest.length ? rest.join(': ') : a.name, price: a.price };
    }),
    qty: bi.qty,
    itemTotal: bi.itemTotal,
  }));
}

export const usePosStore = create<PosState>()((set, get) => ({
  ...load(),

  setMenu(menu) {
    set({ menu, menuFetchedAt: Date.now() });
  },

  newOrder() {
    const today = todayKey();
    const c = get().counter.date === today ? get().counter.n + 1 : 1;
    const order: OpenOrder = { id: newId(), label: `Order ${c}`, items: [], createdAt: Date.now() };
    set((s) => ({ orders: [...s.orders, order], activeOrderId: order.id, counter: { date: today, n: c } }));
    return order.id;
  },

  selectOrder(id) {
    set({ activeOrderId: id });
  },

  setItems(orderId, items) {
    set((s) => ({ orders: s.orders.map((o) => (o.id === orderId ? { ...o, items } : o)) }));
  },

  renameOrder(orderId, label) {
    set((s) => ({ orders: s.orders.map((o) => (o.id === orderId ? { ...o, label } : o)) }));
  },

  discardOrder(orderId) {
    set((s) => ({ orders: s.orders.filter((o) => o.id !== orderId), activeOrderId: s.activeOrderId === orderId ? null : s.activeOrderId }));
  },

  billOrder(orderId, details) {
    const order = get().orders.find((o) => o.id === orderId);
    if (!order || order.items.length === 0) throw new Error('This order has no items.');
    const now = new Date();
    const bill: LocalBill = {
      ...details,
      clientBillId: newId(),
      orderLabel: order.label,
      items: toBillItems(order.items),
      subtotal: cartTotal(order.items),
      deviceCreatedAt: now.toISOString(),
      businessDate: todayKey(now),
      status: 'pending',
    };
    set((s) => ({
      bills: [bill, ...s.bills],
      orders: s.orders.filter((o) => o.id !== orderId),
      activeOrderId: s.activeOrderId === orderId ? null : s.activeOrderId,
    }));
    return bill;
  },

  updateBill(clientBillId, patch) {
    set((s) => ({ bills: s.bills.map((b) => (b.clientBillId === clientBillId ? { ...b, ...patch } : b)) }));
  },

  reopenBill(clientBillId, reason) {
    const bill = get().bills.find((b) => b.clientBillId === clientBillId);
    if (!bill) throw new Error('Bill not found on this device.');
    if (bill.status === 'void') throw new Error('This bill was already reopened.');
    const order: OpenOrder = { id: newId(), label: bill.customerName || bill.orderLabel, items: fromBillItems(bill.items), createdAt: Date.now(), reopenedFrom: bill.billNo ?? bill.clientBillId };
    // A bill that never reached the server is simply cancelled; a synced one sends its void on next sync.
    const neverSynced = bill.status === 'pending' || bill.status === 'failed';
    set((s) => ({
      bills: s.bills.map((b) => (b.clientBillId === clientBillId ? { ...b, status: 'void', voidReason: reason, voidSynced: neverSynced } : b)),
      orders: [...s.orders, order],
      activeOrderId: order.id,
    }));
    return order.id;
  },
}));

// Persist every change synchronously; drop bills older than KEEP_DAYS that are fully synced.
usePosStore.subscribe((s) => {
  const cutoff = todayKey(new Date(Date.now() - KEEP_DAYS * 86_400_000));
  const bills = s.bills.filter((b) => b.businessDate >= cutoff || b.status === 'pending' || b.status === 'failed' || (b.status === 'void' && !b.voidSynced));
  const data: Persisted = { menu: s.menu, menuFetchedAt: s.menuFetchedAt, orders: s.orders, activeOrderId: s.activeOrderId, bills, counter: s.counter };
  try {
    storage.set(KEY, JSON.stringify(data));
  } catch {
    // storage full / unavailable — state stays in memory for this session
  }
});
