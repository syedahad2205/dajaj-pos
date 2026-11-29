/**
 * Admin hub look: one Lucide icon per area (https://lucide.dev, ISC licence)
 * and one accent per section for the tinted icon squares.
 * Icons are imported one file at a time to keep the bundle small.
 */
import type { LucideIcon } from 'lucide-react-native';
import ReceiptIndianRupee from 'lucide-react-native/dist/cjs/icons/receipt-indian-rupee';
import UtensilsCrossed from 'lucide-react-native/dist/cjs/icons/utensils-crossed';
import Boxes from 'lucide-react-native/dist/cjs/icons/boxes';
import MessageSquareHeart from 'lucide-react-native/dist/cjs/icons/message-square-heart';
import LayoutDashboard from 'lucide-react-native/dist/cjs/icons/layout-dashboard';
import CalendarCheck from 'lucide-react-native/dist/cjs/icons/calendar-check';
import ArrowLeftRight from 'lucide-react-native/dist/cjs/icons/arrow-left-right';
import Zap from 'lucide-react-native/dist/cjs/icons/zap';
import Activity from 'lucide-react-native/dist/cjs/icons/activity';
import BookOpenText from 'lucide-react-native/dist/cjs/icons/book-open-text';
import FileChartColumn from 'lucide-react-native/dist/cjs/icons/file-chart-column';
import ChartLine from 'lucide-react-native/dist/cjs/icons/chart-line';
import Landmark from 'lucide-react-native/dist/cjs/icons/landmark';
import Tags from 'lucide-react-native/dist/cjs/icons/tags';
import Truck from 'lucide-react-native/dist/cjs/icons/truck';
import HandCoins from 'lucide-react-native/dist/cjs/icons/hand-coins';
import Sparkles from 'lucide-react-native/dist/cjs/icons/sparkles';
import Users from 'lucide-react-native/dist/cjs/icons/users';
import SlidersHorizontal from 'lucide-react-native/dist/cjs/icons/sliders-horizontal';
import Lock from 'lucide-react-native/dist/cjs/icons/lock';
import PiggyBank from 'lucide-react-native/dist/cjs/icons/piggy-bank';
import ListChecks from 'lucide-react-native/dist/cjs/icons/list-checks';
import History from 'lucide-react-native/dist/cjs/icons/history';
import DatabaseBackup from 'lucide-react-native/dist/cjs/icons/database-backup';
import Bike from 'lucide-react-native/dist/cjs/icons/bike';
import ShoppingBag from 'lucide-react-native/dist/cjs/icons/shopping-bag';
import LayoutGrid from 'lucide-react-native/dist/cjs/icons/layout-grid';
import type { AdminModule } from '@/modules/admin/registry';

export const MODULE_ICONS: Record<string, LucideIcon> = {
  sales: ReceiptIndianRupee,
  menu: UtensilsCrossed,
  stock: Boxes,
  feedback: MessageSquareHeart,

  'finance-dashboard': LayoutDashboard,
  'closing-history': CalendarCheck,
  transactions: ArrowLeftRight,
  'quick-entry': Zap,
  'quick-entry-activity': Activity,
  passbook: BookOpenText,
  reports: FileChartColumn,
  expenseTrends: ChartLine,
  accounts: Landmark,
  categories: Tags,
  vendors: Truck,
  'owner-withdrawals': HandCoins,
  ai: Sparkles,

  users: Users,
  defaults: SlidersHorizontal,
  locks: Lock,
  pigmi: PiggyBank,
  'quick-entry-rules': ListChecks,
  'audit-log': History,
  backup: DatabaseBackup,

  zomato: Bike,
  swiggy: ShoppingBag,
};

export const iconFor = (key: string): LucideIcon => MODULE_ICONS[key] ?? LayoutGrid;

export interface Accent { bg: string; fg: string }

/** Soft tint + strong stroke per section (Tailwind 50/100 + 600/700 shades, like the rest of the app). */
export const SECTION_ACCENT: Record<AdminModule['section'], Accent> = {
  Store: { bg: '#ffedd5', fg: '#c2410c' },                // orange
  Finance: { bg: '#d1fae5', fg: '#047857' },              // emerald
  'Finance settings': { bg: '#e0e7ff', fg: '#4338ca' },   // indigo
  'Delivery platforms': { bg: '#ffe4e6', fg: '#be123c' }, // rose
};

/** Platform tiles carry their own brand colour. */
const ITEM_ACCENT: Record<string, Accent> = {
  zomato: { bg: '#ffe4e6', fg: '#cb202d' },
  swiggy: { bg: '#ffedd5', fg: '#fc8019' },
};

export const accentFor = (m: AdminModule): Accent => ITEM_ACCENT[m.key] ?? SECTION_ACCENT[m.section];
