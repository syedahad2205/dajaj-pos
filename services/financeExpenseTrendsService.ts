import type { Firestore } from "firebase/firestore";
import { DEFAULT_BRANCH_ID, isPnlCashDrawerAccount, pnlLedgerTransactions, roundCurrency, toDateKey } from "@/lib/finance";
import { getDailyClosingsForRange } from "@/services/financeClosingService";
import { getFinanceAccounts } from "@/services/financeAccountsService";
import { getPostedTransactionsForRange } from "@/services/financeTransactionsService";
import { getFinanceDefaultsMap } from "@/services/financeDefaultsService";
import type { ExpenseTrendCategory, ExpenseTrendEntry, ExpenseTrends } from "@/shared/finance/expenseTrends";

const GENERIC = new Set(["", "expense", "quick entry payment"]);

/** A useful name for a ledger expense: its description unless that's just "Expense", then payee / vendor / note / subcategory. */
function entryLabel(t: { description: string; remarks: string; vendorName: string | null; subcategoryName: string | null; categoryName: string | null; paymentMethod: string | null }): string {
  const useful = (v: string | null | undefined) => {
    const text = v?.trim() ?? "";
    return text && !GENERIC.has(text.toLowerCase()) && text.toLowerCase() !== (t.categoryName ?? "").toLowerCase() ? text : null;
  };
  const payee = /Payee:\s*([^·]+)/.exec(t.remarks ?? "")?.[1]?.trim();
  const note = (t.remarks ?? "").split("·").map((x) => x.trim()).find((x) => x && !/^Payee:|^Recorded via/i.test(x));
  return useful(t.description) ?? useful(t.vendorName) ?? (payee ? `Payment to ${payee}` : null) ?? useful(note) ?? useful(t.subcategoryName) ?? (t.paymentMethod ? `${t.categoryName ?? "Expense"} · ${t.paymentMethod.toUpperCase()}` : "Expense");
}

/**
 * Expenses per category per month, for the last `months` months (including
 * the current one). Counts expenses exactly like the Finance Dashboard and
 * the P&L report, so the numbers agree:
 *   - Daily Closing: each LOCKED day's expense lines, by their own category
 *     (Vegetables, Oil, Salary…).
 *   - Ledger: posted expense transactions not paid from the Cash Drawer and
 *     not auto-posted by Daily Closing (pnlLedgerTransactions) — so the
 *     "Daily Closing Cash Expenses" lump is never counted on top.
 * Deposits (Pigmi) and owner withdrawals are not expenses and stay out.
 * Leading months with no expenses at all are dropped (at least 2 months stay).
 */
export async function getExpenseTrends(months: number, db: Firestore, today: string = toDateKey()): Promise<ExpenseTrends> {
  const count = Math.min(24, Math.max(2, Math.round(months)));
  const [y, m] = today.split("-").map(Number);
  const monthKeys: string[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    monthKeys.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  const dateFrom = `${monthKeys[0]}-01`;
  const branchId = DEFAULT_BRANCH_ID;

  const [closings, accounts, transactions, defaultsMap] = await Promise.all([
    getDailyClosingsForRange(dateFrom, today, db, branchId),
    getFinanceAccounts({ branchId }, db),
    getPostedTransactionsForRange(dateFrom, today, db, branchId),
    getFinanceDefaultsMap(db, branchId),
  ]);

  const accountTypeById = new Map(accounts.map((a) => [a.id, a.type]));
  const cashDrawerAccountId = defaultsMap.get("cash_sales")?.destinationAccountId ?? null;
  const isCashDrawer = (accountId: string | null) => isPnlCashDrawerAccount(accountId, cashDrawerAccountId, accountTypeById);
  const { expense: ledgerExpenses } = pnlLedgerTransactions(transactions, isCashDrawer);

  const monthIndex = new Map(monthKeys.map((k, i) => [k, i]));
  const byCategory = new Map<string, { totals: number[]; entries: Map<string, ExpenseTrendEntry[]> }>();
  const add = (category: string, date: string, label: string, amount: number) => {
    const idx = monthIndex.get(date.slice(0, 7));
    if (idx === undefined || !(amount > 0)) return;
    let row = byCategory.get(category);
    if (!row) {
      row = { totals: monthKeys.map(() => 0), entries: new Map() };
      byCategory.set(category, row);
    }
    row.totals[idx] = roundCurrency(row.totals[idx] + amount);
    const month = monthKeys[idx];
    const list = row.entries.get(month) ?? [];
    list.push({ date, label, amount: roundCurrency(amount) });
    row.entries.set(month, list);
  };

  for (const c of closings) {
    if (!c.locked) continue;
    for (const e of c.expenses) add(e.categoryName || "Uncategorized", c.date, e.remarks || e.subcategoryName || "Daily Closing", e.amount);
  }
  for (const t of ledgerExpenses) add(t.categoryName ?? "Uncategorized", t.date, entryLabel(t), t.amount);

  const categories: ExpenseTrendCategory[] = [...byCategory.entries()]
    .map(([name, row]) => ({
      name,
      totals: row.totals,
      total: roundCurrency(row.totals.reduce((s, v) => s + v, 0)),
      topEntries: Object.fromEntries(
        [...row.entries.entries()].map(([month, list]) => [month, list.sort((a, b) => b.amount - a.amount).slice(0, 5)]),
      ),
    }))
    .sort((a, b) => b.total - a.total);

  // Months before the first recorded expense (before Finance was in use) would
  // show as ₹0 and make every line climb from nothing — leave them out.
  const monthTotals = monthKeys.map((_, i) => roundCurrency(categories.reduce((s, c) => s + c.totals[i], 0)));
  const first = Math.min(Math.max(0, monthTotals.findIndex((t) => t > 0)), Math.max(0, monthKeys.length - 2));
  return {
    months: monthKeys.slice(first),
    categories: categories.map((c) => ({ ...c, totals: c.totals.slice(first) })),
    monthTotals: monthTotals.slice(first),
  };
}
