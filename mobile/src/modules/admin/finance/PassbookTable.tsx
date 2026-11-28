/**
 * Passbook entries as a table: Date (date + time on two lines) | Details (max
 * two lines) | Amount (with the balance after it). Newest first. Amounts always
 * show in full and the details give way; tapping a row opens the whole entry.
 * The website's Account Statement (app/admin/finance/accounts/statement) matches.
 */
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Modal } from '@/core/ui/components/Modal';
import { colors } from '@/core/ui/theme/colors';
import type { AccountStatement } from '@/modules/admin/finance/api';
import { Row, rupees } from '@/modules/admin/ui';

type Entry = AccountStatement['rows'][number];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-11-27" → "27 Nov" (adds the year when it isn't this year). */
export function shortDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  return `${d} ${MONTHS[m - 1]}${y !== new Date().getFullYear() ? ` ${String(y).slice(2)}` : ''}`;
}

const TYPE_LABEL: Record<string, string> = { income: 'Income', expense: 'Expense', transfer: 'Transfer', owner_withdrawal: 'Owner withdrawal' };

export function PassbookTable({ statement }: { statement: AccountStatement }) {
  const [open, setOpen] = useState<Entry | null>(null);
  const rows = [...statement.rows].reverse(); // newest first

  return (
    <View>
      <View style={[styles.row, styles.head]}>
        <Text style={[styles.headText, styles.dateCol]}>Date</Text>
        <Text style={[styles.headText, { flex: 1 }]}>Details</Text>
        <Text style={[styles.headText, { textAlign: 'right' }]}>Amount</Text>
      </View>

      {rows.length === 0 ? <Text style={styles.empty}>No entries in this period.</Text> : null}

      {rows.map((r, i) => (
        <EntryRow key={`${r.transactionId}-${r.date}-${r.time}-${i}`} entry={r} onOpen={() => setOpen(r)} />
      ))}

      <View style={[styles.row, styles.openingRow]}>
        <View style={styles.dateCol}>
          <Text style={styles.date}>{shortDate(statement.dateFrom)}</Text>
        </View>
        <Text style={[styles.details, { flex: 1, color: colors.slate500 }]}>Opening balance</Text>
        <View style={styles.amountCol}>
          <Text style={[styles.amount, { color: colors.slate700 }]}>{rupees(statement.openingBalance, 2)}</Text>
        </View>
      </View>

      <Modal visible={!!open} title="Passbook entry" onClose={() => setOpen(null)}>
        {open ? (
          <View>
            <Text style={styles.popupLabel}>{open.label}</Text>
            {open.remarks ? <Text style={styles.popupRemarks}>{open.remarks}</Text> : null}
            <View style={{ height: 8 }} />
            <Row label="Date" value={`${shortDate(open.date)} ${open.date.slice(0, 4)}`} />
            <Row label="Time" value={open.time || '—'} />
            <Row label="Type" value={TYPE_LABEL[open.type] ?? open.type} />
            {open.credit ? <Row label="Money in" value={`+${rupees(open.credit, 2)}`} tone="good" /> : null}
            {open.debit ? <Row label="Money out" value={`−${rupees(open.debit, 2)}`} /> : null}
            <Row label="Balance after" value={rupees(open.runningBalance, 2)} strong />
          </View>
        ) : null}
      </Modal>
    </View>
  );
}

function EntryRow({ entry, onOpen }: { entry: Entry; onOpen: () => void }) {
  const inMoney = entry.credit > 0;
  return (
    <Pressable
      onPress={onOpen}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.slate50 }]}
      accessibilityRole="button"
      accessibilityHint="Shows the full entry"
    >
      <View style={styles.dateCol}>
        <Text style={styles.date}>{shortDate(entry.date)}</Text>
        <Text style={styles.time}>{entry.time || ''}</Text>
      </View>

      <Text style={[styles.details, { flex: 1 }]} numberOfLines={2}>
        <Text style={styles.label}>{entry.label}</Text>
        {entry.remarks ? <Text style={styles.remarks}>{` · ${entry.remarks}`}</Text> : null}
      </Text>

      {/* Amounts take the space they need; the details column gives way. */}
      <View style={styles.amountCol}>
        <Text style={[styles.amount, inMoney && { color: colors.emerald700 }]} numberOfLines={1}>
          {inMoney ? `+${rupees(entry.credit)}` : `−${rupees(entry.debit)}`}
        </Text>
        <Text style={styles.balance} numberOfLines={1}>
          bal {rupees(entry.runningBalance)}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.slate200,
  },
  head: { paddingVertical: 6, borderBottomWidth: 1 },
  headText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase', color: colors.slate400 },
  dateCol: { width: 50 },
  amountCol: { flexShrink: 0, alignItems: 'flex-end', minWidth: 72 },
  date: { fontSize: 13, fontWeight: '800', color: colors.slate800 },
  time: { fontSize: 12, color: colors.slate500, marginTop: 1 },
  details: { fontSize: 14, lineHeight: 19, color: colors.slate800 },
  label: { fontWeight: '700', color: colors.slate900 },
  remarks: { color: colors.slate500, fontSize: 13 },
  amount: { fontSize: 14, fontWeight: '800', color: colors.slate900 },
  balance: { fontSize: 11, color: colors.slate500, marginTop: 2 },
  openingRow: { borderBottomWidth: 0, backgroundColor: colors.slate50, paddingHorizontal: 4, borderRadius: 8, marginTop: 4 },
  empty: { color: colors.slate500, fontSize: 13, padding: 8 },
  popupLabel: { fontSize: 16, fontWeight: '800', color: colors.slate900 },
  popupRemarks: { fontSize: 14, color: colors.slate700, marginTop: 4, lineHeight: 20 },
});
