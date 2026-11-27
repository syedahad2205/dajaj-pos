/**
 * Every Admin area of dajaj.in, as it appears in the app's Admin tab.
 * `screen` is set once the native screen exists; until then the hub shows the
 * item as "coming soon". Riders, Orders and Delivery are parked (not listed).
 * Zomato/Swiggy are listed last and analysed separately.
 */
import type React from 'react';
import { HistoryScreen } from '@/modules/daily-closing/screens/HistoryScreen';

export interface AdminModule {
  key: string;
  title: string;
  description: string;
  section: 'Store' | 'Finance' | 'Finance settings' | 'Delivery platforms';
  /** Native screen; absent = not built yet. */
  screen?: React.ComponentType<any>;
}

export const ADMIN_MODULES: AdminModule[] = [
  { key: 'sales', section: 'Store', title: 'Sales', description: 'Sales by day, item and payment mode' },
  { key: 'menu', section: 'Store', title: 'Menu builder', description: 'Categories, items, prices, availability' },
  { key: 'stock', section: 'Store', title: 'Stock control', description: 'Inventory counts and adjustments' },
  { key: 'feedback', section: 'Store', title: 'Customer feedback', description: 'Feedback from the QR on packaging' },

  { key: 'finance-dashboard', section: 'Finance', title: 'Finance dashboard', description: 'Cash, bank, sales and expenses at a glance' },
  { key: 'closing-history', section: 'Finance', title: 'Closing history', description: 'Past Daily Closings', screen: HistoryScreen },
  { key: 'transactions', section: 'Finance', title: 'Transactions', description: 'Every entry — search, filter, edit' },
  { key: 'quick-entry', section: 'Finance', title: 'Quick entry', description: 'Log an expense or income fast' },
  { key: 'quick-entry-activity', section: 'Finance', title: 'Quick entry activity', description: 'What was entered, by whom' },
  { key: 'passbook', section: 'Finance', title: 'Passbook', description: 'Running balance per account' },
  { key: 'reports', section: 'Finance', title: 'Reports (P&L)', description: 'Profit and loss by period' },
  { key: 'accounts', section: 'Finance', title: 'Accounts', description: 'Cash, bank and other accounts' },
  { key: 'categories', section: 'Finance', title: 'Categories', description: 'Expense and income categories' },
  { key: 'vendors', section: 'Finance', title: 'Vendors', description: 'Suppliers and what you owe them' },
  { key: 'owner-withdrawals', section: 'Finance', title: 'Owner withdrawals', description: 'Money taken out by the owner' },
  { key: 'ai', section: 'Finance', title: 'AI assistant', description: 'Ask questions about your numbers' },

  { key: 'users', section: 'Finance settings', title: 'Managers & Admins', description: 'Who can sign in, and their role' },
  { key: 'defaults', section: 'Finance settings', title: 'Defaults', description: 'Default accounts and values' },
  { key: 'locks', section: 'Finance settings', title: 'Locks', description: 'Lock past periods from edits' },
  { key: 'pigmi', section: 'Finance settings', title: 'Pigmi', description: 'Pigmi deposit settings' },
  { key: 'quick-entry-rules', section: 'Finance settings', title: 'Quick entry rules', description: 'Shortcuts and auto-categorising' },
  { key: 'audit-log', section: 'Finance settings', title: 'Audit log', description: 'Every change, who and when' },
  { key: 'backup', section: 'Finance settings', title: 'Backup', description: 'Export your finance data' },

  { key: 'zomato', section: 'Delivery platforms', title: 'Zomato', description: 'Payouts, reports, analytics' },
  { key: 'swiggy', section: 'Delivery platforms', title: 'Swiggy', description: 'Payouts, reports, categories' },
];

export const moduleByKey = (key: string) => ADMIN_MODULES.find((m) => m.key === key);
