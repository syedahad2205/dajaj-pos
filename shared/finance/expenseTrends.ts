// Expenses by category, month by month — the "Expense trends" report on the
// website (Reports) and in the app (Reports). Built on the server by
// services/financeExpenseTrendsService.ts; shared here so both clients read
// the same shape. Pure types + small helpers, no Firebase.

export interface ExpenseTrendEntry {
  date: string; // YYYY-MM-DD
  label: string; // remark / description
  amount: number;
}

export interface ExpenseTrendCategory {
  name: string;
  /** One total per month, same order as ExpenseTrends.months. */
  totals: number[];
  /** Sum of `totals`. Categories come sorted by this, biggest first. */
  total: number;
  /** Per month (YYYY-MM): that month's biggest entries in this category, at most 5. */
  topEntries: Record<string, ExpenseTrendEntry[]>;
}

export interface ExpenseTrends {
  /** Months covered, oldest first, as YYYY-MM. The last one is the current (partial) month. */
  months: string[];
  categories: ExpenseTrendCategory[];
  /** Total of all categories per month. */
  monthTotals: number[];
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-11" → "Nov" (or "Nov 26" with the year). */
export function monthLabel(month: string, withYear = false): string {
  const [y, m] = month.split("-").map(Number);
  return `${MONTHS[(m || 1) - 1]}${withYear ? ` ${String(y).slice(2)}` : ""}`;
}

/** % change from the previous month, or null when there is nothing to compare with. */
export function changePct(current: number, previous: number): number | null {
  if (!previous) return null;
  return Math.round(((current - previous) / previous) * 100);
}

/**
 * The eight series colours for comparison lines (colour-blind-checked order).
 * A line keeps its colour while others are added or removed.
 */
export const SERIES_COLORS = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"] as const;
export const MAX_COMPARE = SERIES_COLORS.length;
