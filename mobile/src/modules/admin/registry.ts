/**
 * Every Admin area of dajaj.in, as it appears in the app's Admin tab. Each
 * area belongs to a role feature; staff see only the areas their role has.
 * `screen` is set once the native screen exists; until then the hub shows the
 * item as "coming soon". Riders, Orders and Delivery are parked (not listed).
 */
import type React from 'react';
import { canSee, type FeatureKey, type Permissions } from '@shared/features';
import { HistoryScreen } from '@/modules/daily-closing/screens/HistoryScreen';
import { FinanceDashboardScreen } from '@/modules/admin/finance/FinanceDashboardScreen';
import { TransactionsScreen } from '@/modules/admin/finance/TransactionsScreen';
import { AccountsScreen } from '@/modules/admin/finance/AccountsScreen';
import { VendorsScreen } from '@/modules/admin/finance/VendorsScreen';
import { CategoriesScreen } from '@/modules/admin/finance/CategoriesScreen';
import { OwnerWithdrawalsScreen } from '@/modules/admin/finance/OwnerWithdrawalsScreen';
import { AuditLogScreen } from '@/modules/admin/finance/AuditLogScreen';
import { DefaultsScreen } from '@/modules/admin/finance/DefaultsScreen';
import { ReportsScreen } from '@/modules/admin/finance/ReportsScreen';
import { ExpenseTrendsScreen } from '@/modules/admin/finance/ExpenseTrendsScreen';
import { QuickEntryActivityScreen } from '@/modules/admin/finance/QuickEntryActivityScreen';
import { QuickEntryScreen } from '@/modules/admin/finance/QuickEntryScreen';
import { LocksScreen } from '@/modules/admin/finance/LocksScreen';
import { PigmiScreen } from '@/modules/admin/finance/PigmiScreen';
import { PayeeRulesScreen } from '@/modules/admin/finance/PayeeRulesScreen';
import { SalesScreen } from '@/modules/admin/store/SalesScreen';
import { FeedbackScreen } from '@/modules/admin/store/FeedbackScreen';
import { MenuScreen } from '@/modules/admin/store/MenuScreen';
import { StockScreen } from '@/modules/admin/store/StockScreen';
import { AiAssistantScreen } from '@/modules/admin/finance/AiAssistantScreen';
import { makePlatformScreen } from '@/modules/admin/platforms/PlatformScreen';
import { StaffScreen } from '@/modules/admin/screens/StaffScreen';

export interface AdminModule {
  key: string;
  title: string;
  description: string;
  section: 'Store' | 'Finance' | 'Finance settings' | 'Delivery platforms';
  /** Native screen; absent = not built yet. */
  screen?: React.ComponentType<any>;
  /** Kept on the website on purpose (file-based, desktop-sized work) — shown as "On website". */
  webOnly?: boolean;
  /** The role feature that opens this area (shared/features.ts). */
  feature?: FeatureKey;
  /** Only Admins (staff & roles). */
  adminOnly?: boolean;
}

export const ADMIN_MODULES: AdminModule[] = [
  { key: 'sales', feature: 'sales', section: 'Store', title: 'Sales', description: 'Sales by day, item and payment mode', screen: SalesScreen },
  { key: 'menu', feature: 'menu', section: 'Store', title: 'Menu builder', description: 'Categories, items, prices, availability', screen: MenuScreen },
  { key: 'stock', feature: 'stock', section: 'Store', title: 'Stock control', description: 'Mark items out of stock', screen: StockScreen },
  { key: 'feedback', feature: 'feedback', section: 'Store', title: 'Customer feedback', description: 'Feedback from the QR on packaging', screen: FeedbackScreen },

  { key: 'finance-dashboard', feature: 'financeDashboard', section: 'Finance', title: 'Finance dashboard', description: 'Cash, bank, sales and expenses at a glance', screen: FinanceDashboardScreen },
  { key: 'closing-history', feature: 'dailyClosing', section: 'Finance', title: 'Closing history', description: 'Past Daily Closings', screen: HistoryScreen },
  { key: 'transactions', feature: 'transactions', section: 'Finance', title: 'Transactions', description: 'Every entry — search, filter, edit', screen: TransactionsScreen },
  { key: 'quick-entry', feature: 'quickEntry', section: 'Finance', title: 'Quick entry', description: 'Log an expense fast — or from a photo (AI)', screen: QuickEntryScreen },
  { key: 'quick-entry-activity', feature: 'quickEntryActivity', section: 'Finance', title: 'Quick entry activity', description: 'What was entered, by whom', screen: QuickEntryActivityScreen },
  { key: 'passbook', feature: 'accounts', section: 'Finance', title: 'Passbook', description: 'Running balance per account', screen: AccountsScreen },
  { key: 'reports', feature: 'reports', section: 'Finance', title: 'Reports (P&L)', description: 'Profit and loss by period', screen: ReportsScreen },
  { key: 'expenseTrends', feature: 'reports', section: 'Finance', title: 'Expense trends', description: 'Each expense, month by month — compare any', screen: ExpenseTrendsScreen },
  { key: 'accounts', feature: 'accounts', section: 'Finance', title: 'Accounts & statements', description: 'Balances, and each account\'s statement', screen: AccountsScreen },
  { key: 'categories', feature: 'categories', section: 'Finance', title: 'Categories', description: 'Expense and income categories', screen: CategoriesScreen },
  { key: 'vendors', feature: 'vendors', section: 'Finance', title: 'Vendors', description: 'Suppliers and what you owe them', screen: VendorsScreen },
  { key: 'owner-withdrawals', feature: 'ownerWithdrawals', section: 'Finance', title: 'Owner withdrawals', description: 'Money taken out by the owner', screen: OwnerWithdrawalsScreen },
  { key: 'ai', feature: 'aiAssistant', section: 'Finance', title: 'AI assistant', description: 'Ask questions about your numbers', screen: AiAssistantScreen },

  { key: 'users', section: 'Finance settings', title: 'Staff & roles', description: 'Who can sign in, and custom roles', adminOnly: true, screen: StaffScreen },
  { key: 'defaults', feature: 'defaults', section: 'Finance settings', title: 'Defaults', description: 'Default accounts and values', screen: DefaultsScreen },
  { key: 'locks', feature: 'locks', section: 'Finance settings', title: 'Locks', description: 'Lock past periods from edits', screen: LocksScreen },
  { key: 'pigmi', feature: 'pigmi', section: 'Finance settings', title: 'Pigmi', description: 'Pigmi deposit settings', screen: PigmiScreen },
  { key: 'quick-entry-rules', feature: 'quickEntryRules', section: 'Finance settings', title: 'Quick entry rules', description: 'Shortcuts and auto-categorising', screen: PayeeRulesScreen },
  { key: 'audit-log', feature: 'auditLog', section: 'Finance settings', title: 'Audit log', description: 'Every change, who and when', screen: AuditLogScreen },
  { key: 'backup', feature: 'backup', section: 'Finance settings', title: 'Backup', description: 'Excel backup & restore — on dajaj.in', webOnly: true },

  { key: 'zomato', feature: 'zomato', section: 'Delivery platforms', title: 'Zomato', description: 'Import reports, enter payouts, analytics', screen: makePlatformScreen('zomato') },
  { key: 'swiggy', feature: 'swiggy', section: 'Delivery platforms', title: 'Swiggy', description: 'Import orders, enter payouts, item categories', screen: makePlatformScreen('swiggy') },
];

export const moduleByKey = (key: string) => ADMIN_MODULES.find((m) => m.key === key);

/** Areas this person may open: Admin sees all; staff see their role's features. */
export function modulesFor(perms: Permissions, isAdmin: boolean): AdminModule[] {
  return ADMIN_MODULES.filter((m) => (isAdmin ? true : !m.adminOnly && !!m.feature && canSee(perms, m.feature)));
}
