/**
 * Bill history: pick any day (‹ Today ›), search by customer / mobile / bill
 * number, totals for the day, and WhatsApp-PDF any bill.
 * - Today: this device's bills (incl. ones still waiting to sync) plus, when
 *   online, bills from other tills/devices. Reopen & Edit is available on this
 *   device's bills.
 * - Past days: loaded from the server (needs a connection), plus any of this
 *   device's bills for that day that haven't synced yet.
 */
import React, { useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTabBarInset } from '@/core/ui/hooks/useTabBarInset';
import { useQuery } from '@tanstack/react-query';
import { colors, radius } from '@/core/ui/theme/colors';
import { useConnectivityStore } from '@/core/connectivity/useConnectivityStore';
import { Modal } from '@/core/ui/components/Modal';
import { Button } from '@/core/ui/components/Button';
import { fetchBills } from '@/modules/pos/api';
import { todayKey, usePosStore } from '@/modules/pos/store';
import { syncPosBills } from '@/modules/pos/sync';
import { shareOnWhatsApp } from '@/modules/pos/receipt';
import type { LocalBill, ServerBill } from '@/modules/pos/types';
import { shiftDateKey } from '@shared/dates';
import { useCan } from '@/core/auth/permissions';

type Row = { kind: 'local'; bill: LocalBill } | { kind: 'server'; bill: ServerBill };

const shiftDay = shiftDateKey;
function dayLabel(key: string, today: string): string {
  if (key === today) return 'Today';
  if (key === shiftDay(today, -1)) return 'Yesterday';
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}
type FsTime = { seconds?: number; _seconds?: number } | string | undefined;
function isoOf(t: FsTime): string | undefined {
  if (!t) return undefined;
  if (typeof t === 'string') return t;
  const s = t.seconds ?? t._seconds;
  return typeof s === 'number' ? new Date(s * 1000).toISOString() : undefined;
}
function timeOf(iso?: string): string {
  return iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
}

/** Server bill → the shape the receipt/PDF code uses. */
function asLocal(b: ServerBill): LocalBill {
  const x = b as ServerBill & {
    subtotal?: number; deliveryCharge?: number; discount?: number; discountPercent?: number;
    deviceCreatedAt?: FsTime; createdAt?: FsTime;
  };
  return {
    clientBillId: b.clientBillId ?? b.docId,
    orderLabel: b.customer.name,
    customerName: b.customer.name,
    customerMobile: b.customer.mobile,
    items: b.items,
    subtotal: x.subtotal ?? b.items.reduce((s, i) => s + i.itemTotal, 0),
    deliveryCharge: x.deliveryCharge ?? 0,
    discount: x.discount ?? 0,
    discountPercent: x.discountPercent,
    grandTotal: b.grandTotal,
    paymentMode: b.paymentMode as LocalBill['paymentMode'],
    deviceCreatedAt: isoOf(x.deviceCreatedAt) ?? isoOf(x.createdAt) ?? new Date().toISOString(),
    businessDate: b.businessDate ?? '',
    madeBy: b.punchedBy ?? '',
    status: b.status === 'void' ? 'void' : 'synced',
    billNo: b.billNo,
    publicToken: b.publicToken,
    voidReason: b.voidReason,
  };
}

export function BillsScreen({ onOpenPos }: { onOpenPos?: () => void }) {
  const canReopen = useCan('bills', 'write');
  const tabInset = useTabBarInset();
  const isOnline = useConnectivityStore((s) => s.isOnline);
  const today = todayKey();
  const [day, setDay] = useState(today);
  const [search, setSearch] = useState('');
  const bills = usePosStore((s) => s.bills);
  const [reopenTarget, setReopenTarget] = useState<LocalBill | null>(null);
  const [reason, setReason] = useState('');
  const isToday = day === today;

  const server = useQuery({ queryKey: ['posBills', day], queryFn: () => fetchBills(day), enabled: isOnline, staleTime: isToday ? 0 : 5 * 60_000 });

  const rows: Row[] = useMemo(() => {
    const local = bills.filter((b) => b.businessDate === day);
    const serverBills = server.data ?? [];
    let all: Row[];
    if (isToday) {
      const mine = new Set(local.map((b) => b.clientBillId));
      const others = serverBills.filter((b) => !mine.has(b.clientBillId ?? '') && !mine.has(b.docId));
      all = [...local.map((bill) => ({ kind: 'local' as const, bill })), ...others.map((bill) => ({ kind: 'server' as const, bill }))];
    } else {
      // Past day: the server is the record; add this device's bills that never reached it.
      const onServer = new Set(serverBills.flatMap((b) => [b.clientBillId, b.docId]).filter(Boolean) as string[]);
      const unsynced = local.filter((b) => !onServer.has(b.clientBillId));
      all = [...unsynced.map((bill) => ({ kind: 'local' as const, bill })), ...serverBills.map((bill) => ({ kind: 'server' as const, bill }))];
    }
    const q = search.trim().toLowerCase();
    if (!q) return all;
    return all.filter((r) => {
      const name = r.kind === 'local' ? r.bill.customerName : r.bill.customer.name;
      const mobile = (r.kind === 'local' ? r.bill.customerMobile : r.bill.customer.mobile) ?? '';
      const no = r.bill.billNo ?? '';
      return name.toLowerCase().includes(q) || mobile.includes(q) || no.toLowerCase().includes(q);
    });
  }, [bills, server.data, day, isToday, search]);

  const totals = useMemo(() => {
    const t = { Cash: 0, UPI: 0, Card: 0, count: 0, total: 0, voids: 0 };
    for (const r of rows) {
      if (r.bill.status === 'void') {
        t.voids += 1;
        continue;
      }
      const mode = r.bill.paymentMode as 'Cash' | 'UPI' | 'Card';
      if (mode in t) t[mode] += r.bill.grandTotal;
      t.count += 1;
      t.total += r.bill.grandTotal;
    }
    return t;
  }, [rows]);

  const doReopen = () => {
    if (!reopenTarget || !reason.trim()) return;
    try {
      usePosStore.getState().reopenBill(reopenTarget.clientBillId, reason.trim());
      setReopenTarget(null);
      setReason('');
      if (useConnectivityStore.getState().isOnline) void syncPosBills();
      onOpenPos?.();
    } catch (e) {
      Alert.alert('Could not reopen', e instanceof Error ? e.message : 'Try again.');
    }
  };

  const emptyText = !isToday && !isOnline
    ? 'Offline — connect to see past days.'
    : server.isLoading
      ? 'Loading bills…'
      : search.trim()
        ? 'No bills match your search.'
        : isToday ? 'No bills yet today.' : 'No bills on this day.';

  return (
    <SafeAreaView style={[styles.screen, { paddingBottom: tabInset }]} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <Text style={styles.title}>Bills</Text>
        <View style={styles.dayNav}>
          <Pressable hitSlop={10} style={styles.dayBtn} onPress={() => setDay((d) => shiftDay(d, -1))}>
            <Text style={styles.dayArrow}>‹</Text>
          </Pressable>
          <Pressable onPress={() => setDay(today)}>
            <Text style={styles.dayLabel}>{dayLabel(day, today)}</Text>
          </Pressable>
          <Pressable hitSlop={10} style={[styles.dayBtn, isToday && styles.dayBtnOff]} disabled={isToday} onPress={() => setDay((d) => shiftDay(d, 1))}>
            <Text style={styles.dayArrow}>›</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.summary}>
        <Text style={styles.sumBig}>₹{totals.total.toFixed(0)}</Text>
        <Text style={styles.sumSmall}>
          {totals.count} bill{totals.count === 1 ? '' : 's'} · Cash ₹{totals.Cash.toFixed(0)} · UPI ₹{totals.UPI.toFixed(0)} · Card ₹{totals.Card.toFixed(0)}
          {totals.voids ? ` · ${totals.voids} void` : ''}
        </Text>
        {!isOnline && isToday ? <Text style={styles.sumNote}>Offline — showing this device's bills only.</Text> : null}
      </View>

      <TextInput
        style={styles.search}
        value={search}
        onChangeText={setSearch}
        placeholder="Search name, mobile or bill no."
        placeholderTextColor={colors.slate400}
        clearButtonMode="while-editing"
        autoCorrect={false}
      />

      <FlatList
        data={rows}
        keyExtractor={(r) => (r.kind === 'local' ? r.bill.clientBillId : r.bill.docId)}
        contentContainerStyle={{ padding: 12, gap: 8, paddingBottom: 32 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={server.isRefetching} onRefresh={() => { void syncPosBills({ retryFailed: true }); void server.refetch(); }} />}
        ListEmptyComponent={<Text style={styles.muted}>{emptyText}</Text>}
        renderItem={({ item: r }) => {
          if (r.kind === 'server') {
            const b = r.bill;
            const lb = asLocal(b);
            return (
              <View style={[styles.card, b.status === 'void' && styles.void]}>
                <View style={styles.rowBetween}>
                  <Text style={styles.name}>{b.customer.name}</Text>
                  <Text style={styles.amount}>₹{b.grandTotal.toFixed(0)}</Text>
                </View>
                <Text style={styles.muted}>
                  {b.billNo} · {b.paymentMode} · {timeOf(lb.deviceCreatedAt)}
                  {isToday ? ' · other till' : ''}
                  {b.status === 'void' ? ` · VOID${b.voidReason ? ` (${b.voidReason})` : ''}` : ''}
                </Text>
                {b.status !== 'void' ? (
                  <View style={styles.actions}>
                    <Pressable style={styles.wa} onPress={() => void shareOnWhatsApp(lb)}><Text style={styles.waText}>WhatsApp PDF</Text></Pressable>
                  </View>
                ) : null}
              </View>
            );
          }
          const b = r.bill;
          const statusText =
            b.status === 'void' ? `VOID${b.voidReason ? ` · ${b.voidReason}` : ''}` : b.status === 'synced' ? b.billNo ?? '' : b.status === 'failed' ? `Not synced: ${b.syncError ?? ''}` : 'Waiting to sync';
          return (
            <View style={[styles.card, b.status === 'void' && styles.void]}>
              <View style={styles.rowBetween}>
                <Text style={styles.name}>{b.customerName}</Text>
                <Text style={styles.amount}>₹{b.grandTotal.toFixed(0)}</Text>
              </View>
              <Text style={[styles.muted, b.status === 'failed' && styles.failed, b.status === 'pending' && styles.pending]}>
                {statusText} · {b.paymentMode} · {timeOf(b.deviceCreatedAt)}
              </Text>
              {b.status !== 'void' ? (
                <View style={styles.actions}>
                  <Pressable style={styles.wa} onPress={() => void shareOnWhatsApp(b)}><Text style={styles.waText}>WhatsApp PDF</Text></Pressable>
                  {isToday && canReopen ? (
                    <Pressable style={styles.reopen} onPress={() => { setReopenTarget(b); setReason(''); }}><Text style={styles.reopenText}>Reopen & Edit</Text></Pressable>
                  ) : null}
                </View>
              ) : null}
            </View>
          );
        }}
      />

      <Modal visible={!!reopenTarget} title="Reopen this bill?" onClose={() => setReopenTarget(null)}>
        <Text style={styles.muted}>It will be marked void (kept in the record, not in sales) and its items opened as a new order to edit and bill again.</Text>
        <TextInput style={styles.input} value={reason} onChangeText={setReason} placeholder="Reason, e.g. customer added an item" placeholderTextColor={colors.slate400} autoFocus />
        <Button title="Reopen & Edit" disabled={!reason.trim()} onPress={doReopen} />
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.pageBg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 10 },
  title: { fontSize: 22, fontWeight: '900', color: colors.slate900 },
  dayNav: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.white, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.slate200, paddingHorizontal: 4 },
  dayBtn: { paddingHorizontal: 12, paddingVertical: 6 },
  dayBtnOff: { opacity: 0.3 },
  dayArrow: { fontSize: 24, fontWeight: '800', color: colors.slate900 },
  dayLabel: { fontSize: 15, fontWeight: '800', color: colors.slate900, minWidth: 92, textAlign: 'center' },
  summary: { marginHorizontal: 12, marginTop: 8, backgroundColor: colors.white, borderRadius: radius.card, padding: 14, borderWidth: 1, borderColor: colors.slate200 },
  sumBig: { fontSize: 26, fontWeight: '900', color: colors.slate900 },
  sumSmall: { fontSize: 13, color: colors.slate500, marginTop: 2 },
  sumNote: { fontSize: 12, color: colors.amber800, marginTop: 6 },
  search: { marginHorizontal: 12, marginTop: 8, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.slate200, borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: colors.slate900 },
  card: { backgroundColor: colors.white, borderRadius: radius.sm, padding: 12, borderWidth: 1, borderColor: colors.slate200, gap: 4 },
  void: { opacity: 0.55 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  name: { fontSize: 15, fontWeight: '800', color: colors.slate900, flex: 1 },
  amount: { fontSize: 15, fontWeight: '900', color: colors.slate900 },
  muted: { fontSize: 12, color: colors.slate500 },
  failed: { color: colors.rose600, fontWeight: '700' },
  pending: { color: colors.amber800, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 8, marginTop: 6 },
  wa: { backgroundColor: '#25D366', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  waText: { color: colors.white, fontWeight: '800' },
  reopen: { borderWidth: 1, borderColor: colors.slate200, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  reopenText: { color: colors.slate700, fontWeight: '700' },
  input: { borderWidth: 2, borderColor: colors.slate200, borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, marginVertical: 12, color: colors.slate900 },
});
