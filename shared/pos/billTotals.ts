/**
 * Bill maths for the POS. The app shows these totals while billing; the server
 * recomputes them from the items when the bill syncs and never trusts the
 * device's numbers.
 */
import { roundCurrency } from "../money";

export interface BillTotalsInput {
  items: Array<{ itemTotal: number }>;
  deliveryCharge?: number;
  /** Flat ₹ discount (ignored when discountPercent is set). */
  discount?: number;
  /** % discount on the subtotal, 0–100. */
  discountPercent?: number;
}

export interface BillTotals {
  subtotal: number;
  delivery: number;
  discount: number;
  grandTotal: number;
}

export function computeBillTotals(input: BillTotalsInput): BillTotals {
  const subtotal = roundCurrency(input.items.reduce((s, i) => s + i.itemTotal, 0));
  const delivery = Math.max(0, input.deliveryCharge ?? 0);
  const discount =
    input.discountPercent && input.discountPercent > 0
      ? roundCurrency((subtotal * Math.min(input.discountPercent, 100)) / 100)
      : Math.max(0, input.discount ?? 0);
  return { subtotal, delivery, discount, grandTotal: Math.max(0, roundCurrency(subtotal + delivery - discount)) };
}

/** One line: (base price + add-ons) × quantity. */
export function lineTotal(basePrice: number, addonPrices: number[], qty: number): number {
  return roundCurrency((basePrice + addonPrices.reduce((s, p) => s + (p || 0), 0)) * qty);
}
