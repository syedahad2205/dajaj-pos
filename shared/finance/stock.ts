/**
 * Daily Closing → Stock & Shawarmas: types and pure maths.
 * Used by the web (lib/finance.ts re-exports this), the server and the app —
 * keep it free of Firebase/React so every side runs the exact same logic.
 *
 * Estimated sales = Σ (Opening − Closing) × price + Σ shawarmas × price.
 * It is only a cross-check against the day's revenue; it never feeds revenue,
 * the ledger or P&L.
 */
import { roundCurrency } from "../money";

export interface StockItemConfig {
  id: string;
  name: string;
  /** ₹ per piece. null = price not set yet (left out of the estimate, flagged in the UI). */
  unitPrice: number | null;
  active: boolean;
  displayOrder: number;
}

export interface ShawarmaPrices {
  khubbusRoll: number;
  khubbusPlate: number;
  rumaliRoll: number;
  rumaliPlate: number;
}

export type ShawarmaCounts = ShawarmaPrices;

export const SHAWARMA_KINDS: Array<{ key: keyof ShawarmaPrices; label: string }> = [
  { key: "khubbusRoll", label: "Khubbus Roll" },
  { key: "khubbusPlate", label: "Khubbus Plate" },
  { key: "rumaliRoll", label: "Rumali Roll" },
  { key: "rumaliPlate", label: "Rumali Plate" },
];

export const EMPTY_SHAWARMA_COUNTS: ShawarmaCounts = { khubbusRoll: 0, khubbusPlate: 0, rumaliRoll: 0, rumaliPlate: 0 };

export interface DailyClosingStockEntry {
  itemId: string;
  itemName: string;
  /** null on the first day of tracking (no previous count to chain from). */
  opening: number | null;
  closing: number | null;
  order: number | null;
  /** Price snapshot at the time this day's stock was saved. */
  unitPrice: number | null;
  /** Required when Opening ≠ previous day's Closing + Order. */
  mismatchReason?: string | null;
}

export interface EstimatedSalesLine {
  itemId: string;
  itemName: string;
  sold: number;
  unitPrice: number | null;
  amount: number;
}

export interface EstimatedSales {
  lines: EstimatedSalesLine[];
  stockTotal: number;
  shawarmaTotal: number;
  total: number;
  /** Items with a count but no price — not included in total. */
  unpricedItems: string[];
  /** Items whose Closing is more than Opening — sold treated as 0. */
  negativeItems: string[];
}

/** Pure. Sold = Opening − Closing (only when both are known); never negative. */
export function computeEstimatedSales(
  stock: DailyClosingStockEntry[],
  shawarmaSold: ShawarmaCounts,
  shawarmaPrices: ShawarmaPrices | null,
): EstimatedSales {
  const lines: EstimatedSalesLine[] = [];
  const unpricedItems: string[] = [];
  const negativeItems: string[] = [];
  for (const row of stock) {
    if (row.opening === null || row.closing === null) continue;
    const rawSold = roundCurrency(row.opening - row.closing);
    if (rawSold < 0) negativeItems.push(row.itemName);
    const sold = Math.max(0, rawSold);
    if (sold > 0 && row.unitPrice === null) unpricedItems.push(row.itemName);
    lines.push({ itemId: row.itemId, itemName: row.itemName, sold, unitPrice: row.unitPrice, amount: roundCurrency(sold * (row.unitPrice ?? 0)) });
  }
  const stockTotal = roundCurrency(lines.reduce((sum, l) => sum + l.amount, 0));
  const shawarmaTotal = shawarmaPrices
    ? roundCurrency(SHAWARMA_KINDS.reduce((sum, k) => sum + (shawarmaSold[k.key] ?? 0) * shawarmaPrices[k.key], 0))
    : 0;
  return { lines, stockTotal, shawarmaTotal, total: roundCurrency(stockTotal + shawarmaTotal), unpricedItems, negativeItems };
}

/** What today's Opening should be per item: previous day's Closing + Order (null when the previous day didn't count it). */
export function expectedOpeningFromPrevious(previousStock: DailyClosingStockEntry[] | null | undefined): Record<string, number | null> {
  const expected: Record<string, number | null> = {};
  for (const row of previousStock ?? []) {
    expected[row.itemId] = row.closing === null ? null : roundCurrency(row.closing + (row.order ?? 0));
  }
  return expected;
}

/**
 * Zomato/Swiggy sales are priced above DAJAJ's own menu, so Daily Closing's
 * stock check takes a flat AGGREGATOR_MARKUP_PCT off them (₹1,300 → ₹910)
 * before comparing with the stock-based estimate, which uses menu prices.
 * A flat percentage off, as decided by the owner — not ÷ 1.30. Display-only:
 * never used for revenue, the ledger, P&L or Reports.
 */
export const AGGREGATOR_MARKUP_PCT = 30;

/** Revenue with Zomato/Swiggy sales reduced by a flat AGGREGATOR_MARKUP_PCT (platform sales × 0.70). */
export function revenueAtMenuPrices(totalRevenue: number, zomatoSales: number, swiggySales: number): { comparable: number; markupRemoved: number } {
  const platform = (zomatoSales || 0) + (swiggySales || 0);
  const atMenu = roundCurrency(platform * (1 - AGGREGATOR_MARKUP_PCT / 100));
  const markupRemoved = roundCurrency(platform - atMenu);
  return { comparable: roundCurrency(totalRevenue - markupRemoved), markupRemoved };
}

/** Rows whose Opening differs from the expected chain value and have no reason yet. */
export function unexplainedStockMismatches(
  stock: DailyClosingStockEntry[],
  expected: Record<string, number | null>,
): Array<{ itemName: string; opening: number; expected: number }> {
  const out: Array<{ itemName: string; opening: number; expected: number }> = [];
  for (const row of stock) {
    const exp = expected[row.itemId];
    if (exp === null || exp === undefined || row.opening === null) continue;
    if (Math.abs(row.opening - exp) > 0.001 && !row.mismatchReason?.trim()) out.push({ itemName: row.itemName, opening: row.opening, expected: exp });
  }
  return out;
}
