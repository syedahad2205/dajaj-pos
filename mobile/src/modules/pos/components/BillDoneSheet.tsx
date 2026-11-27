/**
 * Shown right after a bill is made: the receipt, payment (and change to
 * return for cash), sync status — the DAJAJ number appears once synced —
 * and the next actions: share on WhatsApp, share elsewhere, start a new order.
 */
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Modal } from '@/core/ui/components/Modal';
import { colors, radius } from '@/core/ui/theme/colors';
import { usePosStore } from '@/modules/pos/store';
import { syncPosBills } from '@/modules/pos/sync';
import { shareAnywhere, shareOnWhatsApp } from '@/modules/pos/receipt';
import { saveBillPdf } from '@/modules/pos/billPdf';

interface Props {
  clientBillId: string | null;
  /** Cash handed over, for the change line (cash bills only). */
  cashReceived?: number;
  onClose: () => void;
  onNewOrder: () => void;
}

const rupees = (n: number) => `₹${n % 1 === 0 ? n.toFixed(0) : n.toFixed(2)}`;

export function BillDoneSheet({ clientBillId, cashReceived, onClose, onNewOrder }: Props) {
  const bill = usePosStore((s) => s.bills.find((b) => b.clientBillId === clientBillId) ?? null);
  const [mobile, setMobile] = useState('');
  const [sharing, setSharing] = useState(false);

  useEffect(() => {
    setMobile(bill?.customerMobile ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientBillId]);

  // Keep a saved PDF of the bill on the device; rebuilt once it gets its DAJAJ number.
  useEffect(() => {
    if (bill) saveBillPdf(bill).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bill?.clientBillId, bill?.billNo, bill?.status]);

  if (!clientBillId || !bill) return null;

  const saveMobile = (v: string) => {
    const digits = v.replace(/[^\d+]/g, '');
    setMobile(digits);
    usePosStore.getState().updateBill(bill.clientBillId, { customerMobile: digits || undefined });
  };
  const run = async (fn: () => Promise<void>) => {
    if (sharing) return;
    setSharing(true);
    try {
      await fn();
    } finally {
      setSharing(false);
    }
  };

  const status =
    bill.status === 'synced'
      ? { text: `Saved · ${bill.billNo}`, style: styles.ok }
      : bill.status === 'failed'
        ? { text: `Not synced — ${bill.syncError ?? 'check and retry'}`, style: styles.bad }
        : { text: 'Saved on this device · syncing…', style: styles.wait };
  const change = bill.paymentMode === 'Cash' && cashReceived ? Math.round((cashReceived - bill.grandTotal) * 100) / 100 : null;

  return (
    <Modal visible title="Bill done" onClose={onClose}>
      <Text style={[styles.status, status.style]}>{status.text}</Text>

      <ScrollView style={styles.receipt} contentContainerStyle={{ gap: 6 }}>
        <View style={styles.rowBetween}>
          <Text style={styles.customer}>{bill.customerName}</Text>
          <Text style={styles.muted}>{new Date(bill.deviceCreatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Text>
        </View>
        {bill.items.map((item, i) => (
          <View key={i} style={styles.rowBetween}>
            <Text style={styles.item} numberOfLines={2}>
              {item.qty} × {item.variant}
              {item.addons.length ? ` (${item.addons.map((a) => a.name.split(': ').pop()).join(', ')})` : ''}
            </Text>
            <Text style={styles.amount}>{rupees(item.itemTotal)}</Text>
          </View>
        ))}
        <View style={styles.divider} />
        {bill.deliveryCharge > 0 ? <View style={styles.rowBetween}><Text style={styles.muted}>Delivery</Text><Text style={styles.muted}>+{rupees(bill.deliveryCharge)}</Text></View> : null}
        {bill.discount > 0 ? <View style={styles.rowBetween}><Text style={styles.muted}>Discount</Text><Text style={styles.muted}>−{rupees(bill.discount)}</Text></View> : null}
        <View style={styles.rowBetween}>
          <Text style={styles.total}>Total · {bill.paymentMode}</Text>
          <Text style={styles.total}>{rupees(bill.grandTotal)}</Text>
        </View>
        {change !== null ? (
          <View style={[styles.changeBox, change < 0 && styles.changeShort]}>
            <Text style={styles.changeText}>{change < 0 ? `Short by ${rupees(-change)}` : `Return change ${rupees(change)}`}</Text>
          </View>
        ) : null}
      </ScrollView>

      <Text style={styles.label}>Customer WhatsApp number (optional)</Text>
      <TextInput
        style={styles.input}
        value={mobile}
        onChangeText={saveMobile}
        placeholder="10-digit mobile"
        placeholderTextColor={colors.slate400}
        keyboardType="phone-pad"
        maxLength={15}
      />
      <View style={styles.actions}>
        <Pressable style={[styles.btn, styles.wa, sharing && styles.busy]} disabled={sharing} onPress={() => void run(() => shareOnWhatsApp(bill))}>
          <Text style={styles.btnTextLight}>{sharing ? 'Preparing PDF…' : `WhatsApp PDF${mobile ? ` · ${mobile}` : ''}`}</Text>
        </Pressable>
        <Pressable style={[styles.btn, styles.secondary]} disabled={sharing} onPress={() => void run(() => shareAnywhere(bill))}>
          <Text style={styles.btnTextDark}>Share…</Text>
        </Pressable>
      </View>
      {bill.status !== 'synced' ? (
        <Text style={styles.hint}>
          {bill.status === 'failed' ? '' : 'The bill can be shared now; its DAJAJ number and link are added once it syncs. '}
          <Text style={styles.link} onPress={() => void syncPosBills({ retryFailed: true })}>Sync now</Text>
        </Text>
      ) : null}
      <Pressable style={[styles.btn, styles.primary]} onPress={onNewOrder}>
        <Text style={styles.btnTextLight}>New order</Text>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  status: { fontSize: 13, fontWeight: '800', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, alignSelf: 'flex-start', marginBottom: 10, overflow: 'hidden' },
  ok: { color: colors.emerald700, backgroundColor: colors.emerald50 },
  wait: { color: colors.amber800, backgroundColor: colors.amber50 },
  bad: { color: colors.rose700, backgroundColor: colors.rose50 },
  receipt: { maxHeight: 320, backgroundColor: colors.slate50, borderRadius: radius.sm, padding: 12, marginBottom: 12 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  customer: { fontSize: 15, fontWeight: '800', color: colors.slate900 },
  muted: { fontSize: 13, color: colors.slate500 },
  item: { fontSize: 14, color: colors.slate700, flex: 1 },
  amount: { fontSize: 14, fontWeight: '700', color: colors.slate800 },
  divider: { height: 1, backgroundColor: colors.slate200, marginVertical: 4 },
  total: { fontSize: 17, fontWeight: '900', color: colors.slate900 },
  changeBox: { marginTop: 6, backgroundColor: colors.emerald50, borderRadius: 8, padding: 10 },
  changeShort: { backgroundColor: colors.rose50 },
  changeText: { fontSize: 16, fontWeight: '900', color: colors.slate900, textAlign: 'center' },
  actions: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  btn: { flex: 1, borderRadius: radius.sm, paddingVertical: 14, alignItems: 'center' },
  wa: { backgroundColor: '#25D366', flex: 2 },
  secondary: { backgroundColor: colors.slate100 },
  primary: { backgroundColor: colors.slate900, flex: 0, marginTop: 4 },
  btnTextLight: { color: colors.white, fontWeight: '800', fontSize: 15 },
  btnTextDark: { color: colors.slate800, fontWeight: '800', fontSize: 15 },
  label: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1, color: colors.slate400, marginBottom: 4 },
  input: { borderWidth: 2, borderColor: colors.slate200, borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: colors.slate900, marginBottom: 10 },
  busy: { opacity: 0.6 },
  hint: { fontSize: 12, color: colors.slate500, marginBottom: 8 },
  link: { color: colors.orange600, fontWeight: '800' },
});
