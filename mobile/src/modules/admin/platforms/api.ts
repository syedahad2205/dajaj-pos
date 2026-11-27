/**
 * Zomato / Swiggy for the app → /api/mobile/v1/admin/platforms/{platform}
 * (services/zomatoService.ts, swiggyService.ts, platformImportService.ts on the
 * server). Types are the subset of each response the screens read.
 */
import { serverApi } from '@/core/api/serverApi';

export type Platform = 'zomato' | 'swiggy';

export interface PlatformImport {
  id: string;
  fileName: string;
  reportStartDate: string;
  reportEndDate: string;
  totalRevenue: number;
  totalQuantity: number;
  status: string;
  ordersParsed?: number;
  // settlement (Zomato)
  netOrderValue?: number;
  finalPayout?: number;
  // settlement (Swiggy)
  totalCustomerPaid?: number;
  netPayout?: number;
  totalDeductions?: number;
  deductionPct?: number;
  financePostingWarnings?: string[];
}

export interface SettlementLine {
  category: string;
  qty: number;
  grossRevenue: number;
  allocatedDeduction: number;
  netRevenue: number;
  sharePct: number;
}

export interface PlatformReport {
  report: {
    csvRevenue: number;
    totalDeductions: number;
    deductionPct: number;
    reconciliationDiff: number;
    netOrderValue?: number;
    finalPayout?: number;
    totalCustomerPaid?: number;
    netPayout?: number;
    categories: SettlementLine[];
    items: Array<{ itemName: string; category: string; qty: number; grossRevenue: number; netRevenue: number }>;
  } | null;
  categories: Array<{ category: string; totalRevenue: number; totalQuantity: number }>;
  items: Array<{ itemName: string; category: string; totalRevenue: number; totalQuantity: number }>;
}

export interface ZomatoAnalytics {
  totalRevenue: number;
  totalQuantity: number;
  hasSettlement: boolean;
  totalFinalPayout?: number;
  totalDeductions?: number;
  overallDeductionPct?: number;
  categories: Array<{ category: string; revenue: number; qty: number; pct: number; netRevenue?: number }>;
  items: Array<{ itemName: string; category: string; revenue: number; qty: number }>;
  revenueByPeriod: Array<{ label: string; revenue: number }>;
}

export type ImportResult =
  | { status: 'conflict'; startDate: string; endDate: string; conflicts: Array<{ id: string; fileName?: string; reportStartDate?: string; reportEndDate?: string }> }
  | { status: 'imported'; importId: string; startDate: string; endDate: string; summary: string; warnings: string[] };

const base = (p: Platform) => `/mobile/v1/admin/platforms/${p}`;

export const platformApi = {
  imports: (p: Platform) => serverApi<{ imports: PlatformImport[] }>('GET', base(p), undefined, { view: 'imports' }).then((r) => r.imports),
  report: (p: Platform, importId: string) => serverApi<PlatformReport>('GET', base(p), undefined, { view: 'report', importId }),
  analytics: (importIds: string[]) => serverApi<{ analytics: ZomatoAnalytics }>('GET', base('zomato'), undefined, { view: 'analytics', importIds: importIds.join(',') }).then((r) => r.analytics),
  swiggyCategories: () =>
    serverApi<{ categories: Array<{ id: string; itemName: string; category: string; subCategory: string; source?: string }> }>('GET', base('swiggy'), undefined, { view: 'categories' }).then((r) => r.categories),
  importCsv: (p: Platform, body: { fileName: string; csvText: string; startDate?: string; endDate?: string; replaceOverlapping?: boolean }) =>
    serverApi<{ result: ImportResult }>('POST', base(p), { action: 'import', ...body }).then((r) => r.result),
  settle: (p: Platform, body: Record<string, number | string | undefined>) => serverApi('POST', base(p), { action: 'settle', ...body }),
  remove: (p: Platform, importId: string) => serverApi('POST', base(p), { action: 'delete', importId }),
  setCategory: (itemName: string, category: string, subCategory: string) => serverApi('POST', base('swiggy'), { action: 'category', itemName, category, subCategory }),
};

export const isSettled = (p: Platform, i: PlatformImport) => (p === 'zomato' ? i.finalPayout !== undefined : i.netPayout !== undefined);
