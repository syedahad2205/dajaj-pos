/**
 * Daily Closing → Stock & Shawarmas for the app. The types and the estimate
 * maths come from repo-root shared/finance/stock.ts — the same code the web
 * and server run. This file only adds app-side view/draft helpers.
 */
import {
  SHAWARMA_KINDS,
  type DailyClosingStockEntry,
  type EstimatedSales,
  type ShawarmaCounts,
  type ShawarmaPrices,
  type StockItemConfig,
} from '@shared/finance/stock';

export * from '@shared/finance/stock';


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

/** Rows whose Opening differs from yesterday's Closing + Order. */
export function isMismatch(expected: number | null | undefined, opening: number | null): boolean {
  return typeof expected === 'number' && opening !== null && Math.abs(opening - expected) > 0.001;
}
