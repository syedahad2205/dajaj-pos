/**
 * Daily Closing → Stock & Shawarmas (type + pure-logic mirror of lib/finance.ts
 * and services/financeClosingService.ts DailyClosingStockView in the web
 * project). Field names MUST match the server exactly — same rules as types.ts.
 *
 * computeEstimatedSales is a display-only cross-check (never feeds revenue),
 * mirrored here so the estimate updates live while typing; the server's
 * stock view stays authoritative for what was saved.
 */

export interface StockItemConfig {
  id: string;
  name: string;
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
  { key: 'khubbusRoll', label: 'Khubbus Roll' },
  { key: 'khubbusPlate', label: 'Khubbus Plate' },
  { key: 'rumaliRoll', label: 'Rumali Roll' },
  { key: 'rumaliPlate', label: 'Rumali Plate' },
];

export interface DailyClosingStockEntry {
  itemId: string;
  itemName: string;
  opening: number | null;
  closing: number | null;
  order: number | null;
  unitPrice: number | null;
  mismatchReason?: string | null;
}

export interface EstimatedSales {
  lines: Array<{ itemId: string; itemName: string; sold: number; unitPrice: number | null; amount: number }>;
  stockTotal: number;
  shawarmaTotal: number;
  total: number;
  unpricedItems: string[];
  negativeItems: string[];
}

export interface DailyClosingStockView {
  date: string;
  locked: boolean;
  config: { items: StockItemConfig[]; shawarmaPrices: ShawarmaPrices };
  stock: DailyClosingStockEntry[];
  shawarmaSold: ShawarmaCounts;
  shawarmaPrices: ShawarmaPrices | null;
  estimatedSales: EstimatedSales;
  expectedOpening: Record<string, number | null>;
  hasPreviousStock: boolean;
  totalRevenue: number;
  closingCash: number | null;
}

/** What PATCH …/stock sends — the whole table every time (safe to replay). */
export interface StockPayload {
  rows: Array<{ itemId: string; opening: number | null; closing: number | null; order: number | null; mismatchReason: string }>;
  shawarmaSold: ShawarmaCounts;
}

export interface RowDraft {
  opening: string;
  closing: string;
  order: string;
  reason: string;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
export const toNum = (v: string): number | null => (v.trim() === '' ? null : Number(v));

export function visibleItems(view: DailyClosingStockView): StockItemConfig[] {
  const savedIds = new Set(view.stock.map((r) => r.itemId));
  return view.config.items.filter((i) => i.active || savedIds.has(i.id));
}

/** Drafts for a freshly loaded day: saved values, else Opening pre-filled from yesterday's Closing + Order. */
export function draftsFromView(view: DailyClosingStockView): { rows: Record<string, RowDraft>; shawarma: Record<string, string> } {
  const byId = new Map(view.stock.map((r) => [r.itemId, r]));
  const rows: Record<string, RowDraft> = {};
  for (const item of view.config.items) {
    const saved = byId.get(item.id);
    const expected = view.expectedOpening[item.id];
    const opening = saved?.opening ?? (typeof expected === 'number' ? expected : null);
    rows[item.id] = {
      opening: opening === null ? '' : String(opening),
      closing: saved?.closing == null ? '' : String(saved.closing),
      order: saved?.order == null ? '' : String(saved.order),
      reason: saved?.mismatchReason ?? '',
    };
  }
  const shawarma = Object.fromEntries(SHAWARMA_KINDS.map((k) => [k.key, String(view.shawarmaSold[k.key] ?? 0)]));
  return { rows, shawarma };
}

export function buildStockPayload(items: StockItemConfig[], rows: Record<string, RowDraft>, shawarma: Record<string, string>): StockPayload {
  return {
    rows: items.map((i) => ({
      itemId: i.id,
      opening: toNum(rows[i.id]?.opening ?? ''),
      closing: toNum(rows[i.id]?.closing ?? ''),
      order: toNum(rows[i.id]?.order ?? ''),
      mismatchReason: rows[i.id]?.reason ?? '',
    })),
    shawarmaSold: Object.fromEntries(SHAWARMA_KINDS.map((k) => [k.key, Number(shawarma[k.key]) || 0])) as unknown as ShawarmaCounts,
  };
}

/** Mirror of lib/finance.ts computeEstimatedSales. */
export function computeEstimatedSales(stock: DailyClosingStockEntry[], sold: ShawarmaCounts, prices: ShawarmaPrices | null): EstimatedSales {
  const lines: EstimatedSales['lines'] = [];
  const unpricedItems: string[] = [];
  const negativeItems: string[] = [];
  for (const row of stock) {
    if (row.opening === null || row.closing === null) continue;
    const rawSold = round2(row.opening - row.closing);
    if (rawSold < 0) negativeItems.push(row.itemName);
    const s = Math.max(0, rawSold);
    if (s > 0 && row.unitPrice === null) unpricedItems.push(row.itemName);
    lines.push({ itemId: row.itemId, itemName: row.itemName, sold: s, unitPrice: row.unitPrice, amount: round2(s * (row.unitPrice ?? 0)) });
  }
  const stockTotal = round2(lines.reduce((sum, l) => sum + l.amount, 0));
  const shawarmaTotal = prices ? round2(SHAWARMA_KINDS.reduce((sum, k) => sum + (sold[k.key] ?? 0) * prices[k.key], 0)) : 0;
  return { lines, stockTotal, shawarmaTotal, total: round2(stockTotal + shawarmaTotal), unpricedItems, negativeItems };
}

/** Rows whose Opening differs from yesterday's Closing + Order. */
export function isMismatch(expected: number | null | undefined, opening: number | null): boolean {
  return typeof expected === 'number' && opening !== null && Math.abs(opening - expected) > 0.001;
}
