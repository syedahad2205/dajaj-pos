/**
 * POS types. Menu shapes mirror lib/menu-builder.ts (web) — field names must
 * match the server. Bill item shape mirrors BillItem in lib/firestore.ts.
 */

export type MenuNodeType = 'category' | 'variant' | 'modifierGroup' | 'modifier';

export interface MenuTreeNode {
  id: string;
  name: string;
  parentId: string | null;
  type: MenuNodeType;
  price: number;
  selectionType: 'single' | 'multiple' | '';
  minSelection: number;
  maxSelection: number;
  description: string;
  imageUrl: string;
  isAvailable: boolean;
  order: number;
  children: MenuTreeNode[];
}

export interface PosModifier {
  id: string;
  groupName: string;
  name: string;
  price: number;
}

export interface CartItem {
  id: string;
  variantId: string;
  /** Category name (bill "name"). */
  name: string;
  /** Variant name (bill "variant"). */
  variantLabel: string;
  basePrice: number;
  modifiers: PosModifier[];
  qty: number;
  itemTotal: number;
}

/** An order being built on this device (kept on the device, works offline). */
export interface OpenOrder {
  id: string;
  label: string;
  items: CartItem[];
  createdAt: number;
  /** Bill this order was reopened from, if any. */
  reopenedFrom?: string;
}

/** Mirrors BillItem in lib/firestore.ts. */
export interface BillItem {
  sku: string;
  name: string;
  variant: string;
  qty: number;
  basePrice: number;
  addons: { name: string; price: number }[];
  itemTotal: number;
}

export type PaymentMode = 'Cash' | 'Card' | 'UPI';

/**
 * A bill made on this device. status:
 *   pending — saved on the device, not yet on the server (offline or not synced yet)
 *   synced  — on the server, has a real DAJAJ number and customer link
 *   failed  — the server refused it (reason in syncError); needs a look
 *   void    — cancelled via Reopen & Edit (synced voids also go to the server)
 */
export interface LocalBill {
  clientBillId: string;
  orderLabel: string;
  customerName: string;
  customerMobile?: string;
  items: BillItem[];
  subtotal: number;
  deliveryCharge: number;
  discount: number;
  discountPercent?: number;
  grandTotal: number;
  paymentMode: PaymentMode;
  cashCollected?: number;
  deviceCreatedAt: string;
  /** Device-local business day (YYYY-MM-DD). */
  businessDate: string;
  madeBy: string;
  status: 'pending' | 'synced' | 'failed' | 'void';
  billNo?: string;
  publicToken?: string;
  syncError?: string;
  /** Set when the bill is voided; a synced bill's void is sent to the server. */
  voidReason?: string;
  voidSynced?: boolean;
}

/** A bill as returned by GET /pos/bills (server). */
export interface ServerBill {
  docId: string;
  billNo: string;
  publicToken: string;
  customer: { name: string; mobile?: string };
  items: BillItem[];
  grandTotal: number;
  paymentMode: string;
  status?: 'issued' | 'void';
  businessDate?: string;
  clientBillId?: string;
  voidReason?: string;
  punchedBy?: string;
}
