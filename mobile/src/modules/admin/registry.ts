/**
 * Every Admin area of dajaj.in, as it appears in the app's Admin tab.
 * `screen` is set once the native screen exists; until then the hub shows the
 * item as "coming soon". Riders, Orders and Delivery are parked (not listed).
 */
import type React from 'react';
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
}

export const ADMIN_MODULES: AdminModule[] = [
  { key: 'sales', section: 'Store', title: 'Sales', description: 'Sales by day, item and payment mode', screen: SalesScreen },
  { key: 'menu', section: 'Store', title: 'Menu builder', description: 'Categories, items, prices, availability', screen: MenuScreen },
  { key: 'stock', section: 'Store', title: 'Stock control', description: 'Mark items out of stock', screen: StockScreen },
  { key: 'feedback', section: 'Store', title: 'Customer feedback', description: 'Feedback from the QR on packaging', screen: FeedbackScreen },

  { key: 'finance-dashboard', section: 'Finance', title: 'Finance dashboard', description: 'Cash, bank, sales and expenses at a glance', screen: FinanceDashboardScreen },
  { key: 'closing-history', section: 'Finance', title: 'Closing history', description: 'Past Daily Closings', screen: HistoryScreen },
  { key: 'transactions', section: 'Finance', title: 'Transactions', description: 'Every entry — search, filter, edit', screen: TransactionsScreen },
  { key: 'quick-entry', section: 'Finance', title: 'Quick entry', description: 'Log an expense or income fast', screen: QuickEntryScreen },
  { key: 'quick-entry-activity', section: 'Finance', title: 'Quick entry activity', description: 'What was entered, by whom', screen: QuickEntryActivityScreen },
  { key: 'passbook', section: 'Finance', title: 'Passbook', description: 'Running balance per account', screen: AccountsScreen },
  { key: 'reports', section: 'Finance', title: 'Reports (P&L)', description: 'Profit and loss by period', screen: ReportsScreen },
  { key: 'accounts', section: 'Finance', title: 'Accounts & statements', description: 'Balances, and each account\'s statement', screen: AccountsScreen },
  { key: 'categories', section: 'Finance', title: 'Categories', description: 'Expense and income categories', screen: CategoriesScreen },
  { key: 'vendors', section: 'Finance', title: 'Vendors', description: 'Suppliers and what you owe them', screen: VendorsScreen },
  { key: 'owner-withdrawals', section: 'Finance', title: 'Owner withdrawals', description: 'Money taken out by the owner', screen: OwnerWithdrawalsScreen },
  { key: 'ai', section: 'Finance', title: 'AI assistant', description: 'Ask questions about your numbers', screen: AiAssistantScreen },

  { key: 'users', section: 'Finance settings', title: 'Managers & Admins', description: 'Who can sign in, and their role', screen: StaffScreen },
  { key: 'defaults', section: 'Finance settings', title: 'Defaults', description: 'Default accounts and values', screen: DefaultsScreen },
  { key: 'locks', section: 'Finance settings', title: 'Locks', description: 'Lock past periods from edits', screen: LocksScreen },
  { key: 'pigmi', section: 'Finance settings', title: 'Pigmi', description: 'Pigmi deposit settings', screen: PigmiScreen },
  { key: 'quick-entry-rules', section: 'Finance settings', title: 'Quick entry rules', description: 'Shortcuts and auto-categorising', screen: PayeeRulesScreen },
  { key: 'audit-log', section: 'Finance settings', title: 'Audit log', description: 'Every change, who and when', screen: AuditLogScreen },
  { key: 'backup', section: 'Finance settings', title: 'Backup', description: 'Excel backup & restore — on dajaj.in', webOnly: true },

  { key: 'zomato', section: 'Delivery platforms', title: 'Zomato', description: 'Import reports, enter payouts, analytics', screen: makePlatformScreen('zomato') },
  { key: 'swiggy', section: 'Delivery platforms', title: 'Swiggy', description: 'Import orders, enter payouts, item categories', screen: makePlatformScreen('swiggy') },
];

export const moduleByKey = (key: string) => ADMIN_MODULES.find((m) => m.key === key);
