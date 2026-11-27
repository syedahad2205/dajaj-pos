/**
 * Today's bills: this device's bills (incl. ones still waiting to sync) plus,
 * when online, bills from other tills/devices for the same day.
 * Actions on this device's bills: share on WhatsApp, Reopen & Edit (voids the
 * bill with a reason and opens its items as a new order).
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

type Row = { kind: 'local'; bill: LocalBill } | { kind: 'server'; bill: ServerBill };

export function BillsScreen({ onOpenPos }: { onOpenPos?: () => void }) {
  const tabInset = useTabBarInset();
  const isOnline = useConnectivityStore((s) => s.isOnline);
  const today = todayKey();
  const bills = usePosStore((s) => s.bills);
  const [reopenTarget, setReopenTarget] = useState<LocalBill | null>(null);
  const [reason, setReason] = useState('');

  const server = useQuery({ queryKey: ['posBills', today], queryFn: () => fetchBills(today), enabled: isOnline });

  const rows: Row[] = useMemo(() => {
    const local = bills.filter((b) => b.businessDate === today);
    const mine = new Set(local.map((b) => b.clientBillId));
    const others = (server.data ?? []).filter((b) => !mine.has(b.clientBillId ?? '') && !mine.has(b.docId));
    return [...local.map((bill) => ({ kind: 'local' as const, bill })), ...others.map((bill) => ({ kind: 'server' as const, bill }))];
  }, [bills, server.data, today]);

  const totals = useMemo(() => {
    const t = { Cash: 0, UPI: 0, Card: 0, count: 0, total: 0 };
    for (const r of rows) {
      const isVoid = r.kind === 'local' ? r.bill.status === 'void' : r.bill.status === 'void';
      if (isVoid) continue;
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

  return (
    <SafeAreaView style={[styles.screen, { paddingBottom: tabInset }]} edges={['top', 'left', 'right']}>
      <Text style={styles.title}>Today's Bills</Text>
      <View style={styles.summary}>
        <Text style={styles.sumBig}>₹{totals.total.toFixed(0)}</Text>
        <Text style={styles.sumSmall}>{totals.count} bills · Cash ₹{totals.Cash.toFixed(0)} · UPI ₹{totals.UPI.toFixed(0)} · Card ₹{totals.Card.toFixed(0)}</Text>
        {!isOnline ? <Text style={styles.sumNote}>Offline — showing this device's bills only.</Text> : null}
      </View>
      <FlatList
        data={rows}
        keyExtractor={(r) => (r.kind === 'local' ? r.bill.clientBillId : r.bill.docId)}
        contentContainerStyle={{ padding: 12, gap: 8, paddingBottom: 32 }}
        refreshControl={<RefreshControl refreshing={server.isRefetching} onRefresh={() => { void syncPosBills({ retryFailed: true }); void server.refetch(); }} />}
        ListEmptyComponent={<Text style={styles.muted}>No bills yet today.</Text>}
        renderItem={({ item: r }) => {
          if (r.kind === 'server') {
            const b = r.bill;
            return (
              <View style={[styles.card, b.status === 'void' && styles.void]}>
                <View style={styles.rowBetween}>
                  <Text style={styles.name}>{b.customer.name}</Text>
                  <Text style={styles.amount}>₹{b.grandTotal.toFixed(0)}</Text>
                </View>
                <Text style={styles.muted}>{b.billNo} · {b.paymentMode} · other till{b.status === 'void' ? ` · VOID${b.voidReason ? ` (${b.voidReason})` : ''}` : ''}</Text>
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
                {statusText} · {b.paymentMode} · {new Date(b.deviceCreatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </Text>
              {b.status !== 'void' ? (
                <View style={styles.actions}>
                  <Pressable style={styles.wa} onPress={() => void shareOnWhatsApp(b)}><Text style={styles.waText}>WhatsApp</Text></Pressable>
                  <Pressable style={styles.reopen} onPress={() => { setReopenTarget(b); setReason(''); }}><Text style={styles.reopenText}>Reopen & Edit</Text></Pressable>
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
  title: { fontSize: 22, fontWeight: '900', color: colors.slate900, paddingHorizontal: 16, paddingTop: 10 },
  summary: { marginHorizontal: 12, marginTop: 8, backgroundColor: colors.white, borderRadius: radius.card, padding: 14, borderWidth: 1, borderColor: colors.slate200 },
  sumBig: { fontSize: 26, fontWeight: '900', color: colors.slate900 },
  sumSmall: { fontSize: 13, color: colors.slate500, marginTop: 2 },
  sumNote: { fontSize: 12, color: colors.amber800, marginTop: 6 },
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
