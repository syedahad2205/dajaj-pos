/**
 * Typed calls to the website's Finance API (/api/finance/*). The server owns
 * all Finance rules (services/finance*.ts); these types are the subset of each
 * response that the app reads — field names match lib/finance.ts and the
 * services exactly.
 */
import { serverApi } from '@/core/api/serverApi';
import type { ExpenseTrends } from '@shared/finance/expenseTrends';

export type TxnType = 'income' | 'expense' | 'transfer' | 'owner_withdrawal';

export interface Txn {
  id: string;
  type: TxnType;
  date: string;
  time: string;
  categoryName: string | null;
  subcategoryName: string | null;
  description: string;
  amount: number;
  fromAccountName: string | null;
  toAccountName: string | null;
  vendorName: string | null;
  paymentMethod: string | null;
  remarks: string;
  referenceNumber: string;
  status: 'posted' | 'void';
  createdByName: string;
  autoPosted?: boolean;
}

export interface TxnPage {
  transactions: Txn[];
  total: number;
  page: number;
  totalPages: number;
}

export interface DashboardSummary {
  cards: {
    todayCashRevenue: number;
    todayCashExpense: number;
    todayPigmiDeposit: number;
    todayTotalRevenue: number;
    todayProfit: number;
    cashOnHand: number;
    pigmiBalance: number;
    bankBalance: number;
    pendingSettlements: number;
    monthlyRevenue: number;
    monthlyExpense: number;
    monthlyProfit: number;
    monthlyWithdrawn?: number;
    monthlyRetainedProfit?: number;
  };
  revenueExpenseTrend: Array<{ date: string; revenue: number; expense: number; netCashFlow: number }>;
  categoryWiseExpenses: Array<{ label: string; amount: number }>;
  incomeSources: Array<{ label: string; amount: number }>;
  topExpenseCategories: Array<{ label: string; amount: number }>;
}

export interface Account {
  id: string;
  name: string;
  type: string;
  openingBalance: number;
  currentBalance: number;
  status: string;
  description: string;
}

export interface AccountStatement {
  accountName: string;
  dateFrom: string;
  dateTo: string;
  openingBalance: number;
  closingBalance: number;
  totalDebits: number;
  totalCredits: number;
  rows: Array<{ transactionId: string; date: string; time: string; type: TxnType; label: string; remarks: string; debit: number; credit: number; runningBalance: number }>;
}

export interface Vendor {
  id: string;
  name: string;
  phone: string;
  gstNumber: string;
  address: string;
  notes: string;
  defaultExpenseCategoryName: string | null;
  active: boolean;
  totalPurchases: number;
  transactionCount: number;
}

export interface Category {
  id: string;
  name: string;
  active: boolean;
  description: string;
  transactionCount: number;
}

export interface AuditLog {
  id: string;
  module: string;
  entityLabel: string;
  action: string;
  userName: string;
  reason: string | null;
  timestamp?: { seconds?: number; _seconds?: number } | string;
}

export interface FinanceDefault {
  id: string;
  eventName: string;
  destinationAccountName: string | null;
  description: string;
  isActive: boolean;
}

export interface PnlReport {
  summary: {
    closedDays: number;
    draftDays: number;
    totalRevenue: number;
    totalExpense: number;
    netPnl: number;
    revenueBreakdown: { cashSales: number; pigmi: number; upi: number; zomato: number; swiggy: number; otherIncome: number; ledgerIncome: number };
    expenseByCategory: Array<{ label: string; amount: number }>;
    ledgerIncomeByCategory: Array<{ label: string; amount: number }>;
    juiceLab: { days: number; revenue: number; collected: number; pending: number };
    ownerWithdrawals?: number;
    retainedProfit?: number;
  };
}

export interface QuickEntryActivity {
  id: string;
  action: string;
  userName: string;
  transactionId: string | null;
  detail: Record<string, unknown>;
  timestamp?: AuditLog['timestamp'];
}

export interface QuickEntryInput {
  amount: number;
  date: string;
  time: string;
  accountId: string;
  payee: string;
  categoryId: string;
  paymentMethod: string | null;
  referenceNumber: string;
  notes: string;
  /** From a photo read by AI (kept with the entry for the activity log). */
  aiExtracted?: AiPayment | null;
  matchedPayeeRuleId?: string | null;
  duplicateOverridden?: boolean;
}

/** What the AI read from a payment photo (mirrors lib/quickEntry.ts AIExtractedPayment). */
export interface AiPayment {
  amount: number | null;
  date: string | null;
  time: string | null;
  status: 'success' | 'failed' | 'pending' | 'unknown';
  paymentMethod: 'upi' | 'card' | 'bank_transfer' | 'cash' | 'cheque' | 'other' | null;
  payee: string | null;
  referenceNumber: string | null;
  notes: string | null;
  confidence: number;
  readable: boolean;
}

export interface QuickEntryAnalysis {
  extracted: AiPayment;
  aiError: string | null;
  defaultAccountId: string | null;
  matchedCategoryId: string | null;
  matchedPayeeRuleId: string | null;
  duplicates: Array<{ transactionId: string; date: string; time: string; amount: number; description: string; categoryName: string | null; referenceNumber: string }>;
}

export interface ClosingRow {
  date: string;
  locked: boolean;
  closingTime?: string | null;
  closedByName?: string | null;
  reopenCount: number;
  needsBackfill?: boolean;
  totalRevenue: number;
  deposits: Array<{ type: string; amount: number }>;
}

export interface PayeeRule {
  id: string;
  payeeLabel: string;
  categoryId: string;
  categoryName: string;
  active: boolean;
}

export const financeApi = {
  dashboard: () => serverApi<{ summary: DashboardSummary }>('GET', '/finance/dashboard').then((r) => r.summary),
  transactions: (q: { dateFrom: string; dateTo: string; type?: TxnType; search?: string; page?: number }) =>
    serverApi<TxnPage>('GET', '/finance/transactions', undefined, { ...q, pageSize: 50 }),
  voidTransaction: (id: string, reason: string) => serverApi('POST', `/finance/transactions/${id}/void`, { reason }),
  accounts: () => serverApi<{ accounts: Account[] }>('GET', '/finance/accounts').then((r) => r.accounts),
  statement: (id: string, dateFrom: string, dateTo: string) =>
    serverApi<{ statement: AccountStatement }>('GET', `/finance/accounts/${id}/statement`, undefined, { dateFrom, dateTo }).then((r) => r.statement),
  vendors: () => serverApi<{ vendors: Vendor[] }>('GET', '/finance/vendors').then((r) => r.vendors),
  expenseCategories: () => serverApi<{ categories: Category[] }>('GET', '/finance/expense-categories').then((r) => r.categories),
  incomeCategories: () => serverApi<{ categories: Category[] }>('GET', '/finance/income-categories').then((r) => r.categories),
  ownerWithdrawals: () => serverApi<{ withdrawals: Txn[] }>('GET', '/finance/owner-withdrawals').then((r) => r.withdrawals),
  auditLogs: () => serverApi<{ logs: AuditLog[] }>('GET', '/finance/audit-logs').then((r) => r.logs),
  pnl: (dateFrom: string, dateTo: string) => serverApi<PnlReport>('GET', '/finance/reports/pnl', undefined, { dateFrom, dateTo }),
  /** Expenses per category per month (same report as the website's Reports page). */
  expenseTrends: (months: number) =>
    serverApi<{ trends: ExpenseTrends }>('GET', '/finance/reports/expense-trends', undefined, { months: String(months) }).then((r) => r.trends),
  quickEntryActivity: () => serverApi<{ logs: QuickEntryActivity[] }>('GET', '/finance/quick-entry/activity').then((r) => r.logs),
  /** Read a payment screenshot/receipt photo with AI (same reader as the website). */
  analyzeQuickEntry: (imageBase64: string, mimeType: string) =>
    serverApi<QuickEntryAnalysis>('POST', '/finance/quick-entry/analyze', { imageBase64, mimeType }),
  saveQuickEntry: (input: QuickEntryInput) => serverApi<{ transaction: Txn }>('POST', '/finance/quick-entry/save', input).then((r) => r.transaction),
  closings: (dateFrom: string, dateTo: string) =>
    serverApi<{ closings: ClosingRow[] }>('GET', '/finance/closing', undefined, { dateFrom, dateTo }).then((r) => [...r.closings].sort((a, b) => (a.date < b.date ? 1 : -1))),
  reopenClosing: (date: string, reason: string) => serverApi('POST', `/finance/closing/${date}/reopen`, { reason }),
  backfillClosing: (date: string) => serverApi('POST', `/finance/closing/${date}/backfill`, {}),
  payeeRules: () => serverApi<{ rules: PayeeRule[] }>('GET', '/finance/quick-entry/payee-rules').then((r) => r.rules),
  addPayeeRule: (payeeLabel: string, categoryId: string) => serverApi('POST', '/finance/quick-entry/payee-rules', { payeeLabel, categoryId }),
  updatePayeeRule: (id: string, patch: { payeeLabel?: string; categoryId?: string; active?: boolean }) => serverApi('PATCH', `/finance/quick-entry/payee-rules/${id}`, patch),
  defaults: () => serverApi<{ defaults: FinanceDefault[] }>('GET', '/finance/defaults').then((r) => r.defaults),
};

export const fsTime = (t: AuditLog['timestamp']): string => {
  if (!t) return '';
  if (typeof t === 'string') return new Date(t).toLocaleString('en-IN');
  const s = t.seconds ?? t._seconds;
  return typeof s === 'number' ? new Date(s * 1000).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
};
