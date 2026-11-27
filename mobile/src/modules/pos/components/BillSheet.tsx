/**
 * Confirm a bill: customer, delivery charge, discount (₹ or %), payment mode,
 * and for cash the change to return. Saves on the device immediately (works
 * offline); the sync engine sends it to the server.
 */
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Modal } from '@/core/ui/components/Modal';
import { Button } from '@/core/ui/components/Button';
import { colors, radius } from '@/core/ui/theme/colors';
import type { OpenOrder, PaymentMode } from '@/modules/pos/types';
import { computeBillTotals } from '@shared/pos/billTotals';

export interface BillDetails {
  customerName: string;
  customerMobile?: string;
  deliveryCharge: number;
  discount: number;
  discountPercent?: number;
  grandTotal: number;
  paymentMode: PaymentMode;
  cashCollected?: number;
  /** Cash handed over by the customer (cash bills) — only for the change shown after billing. */
  cashReceived?: number;
}

interface Props {
  order: OpenOrder | null;
  onClose: () => void;
  onConfirm: (details: BillDetails) => void;
}

const num = (v: string) => (Number.isFinite(parseFloat(v)) ? parseFloat(v) : 0);
const round2 = (n: number) => Math.round(n * 100) / 100;

export function BillSheet({ order, onClose, onConfirm }: Props) {
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [delivery, setDelivery] = useState('');
  const [discount, setDiscount] = useState('');
  const [discountType, setDiscountType] = useState<'amount' | 'percent'>('amount');
  const [mode, setMode] = useState<PaymentMode>('Cash');
  const [cashGiven, setCashGiven] = useState('');
  const [upiCash, setUpiCash] = useState('');

  useEffect(() => {
    if (order) {
      setName(order.label);
      setMobile('');
      setDelivery('');
      setDiscount('');
      setDiscountType('amount');
      setMode('Cash');
      setCashGiven('');
      setUpiCash('');
    }
  }, [order]);

  if (!order) return null;
  const discountInput = Math.max(0, num(discount));
  // Same maths the server re-runs when the bill syncs (shared/pos/billTotals).
  const { subtotal, delivery: deliveryNum, discount: discountNum, grandTotal: total } = computeBillTotals({
    items: order.items,
    deliveryCharge: num(delivery),
    discount: discountType === 'amount' ? discountInput : 0,
    discountPercent: discountType === 'percent' ? discountInput : undefined,
  });
  const change = round2(num(cashGiven) - total);

  const input = (value: string, set: (v: string) => void, placeholder: string, kb: 'decimal-pad' | 'phone-pad' | 'default' = 'decimal-pad') => (
    <TextInput style={styles.input} value={value} onChangeText={set} placeholder={placeholder} placeholderTextColor={colors.slate400} keyboardType={kb} />
  );

  return (
    <Modal visible title="Confirm Bill" onClose={onClose}>
      <ScrollView style={{ maxHeight: 520 }} contentContainerStyle={{ gap: 12, paddingBottom: 8 }} keyboardShouldPersistTaps="handled">
        <View style={styles.row2}>
          <View style={styles.flex}><Text style={styles.label}>Customer</Text>{input(name, setName, 'Name', 'default')}</View>
          <View style={styles.flex}><Text style={styles.label}>Mobile (optional)</Text>{input(mobile, setMobile, 'For WhatsApp bill', 'phone-pad')}</View>
        </View>
        <View style={styles.row2}>
          <View style={styles.flex}><Text style={styles.label}>Delivery charge</Text>{input(delivery, setDelivery, '₹ 0')}</View>
          <View style={styles.flex}>
            <View style={styles.labelRow}>
              <Text style={styles.label}>Discount</Text>
              <View style={styles.toggle}>
                {(['amount', 'percent'] as const).map((t) => (
                  <Pressable key={t} onPress={() => setDiscountType(t)} style={[styles.toggleBtn, discountType === t && styles.toggleOn]}>
                    <Text style={[styles.toggleText, discountType === t && styles.toggleTextOn]}>{t === 'amount' ? '₹' : '%'}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
            {input(discount, setDiscount, discountType === 'percent' ? '% 0' : '₹ 0')}
          </View>
        </View>

        <View style={styles.totals}>
          <View style={styles.tRow}><Text style={styles.tLabel}>Subtotal</Text><Text style={styles.tValue}>₹{subtotal.toFixed(2)}</Text></View>
          {deliveryNum > 0 ? <View style={styles.tRow}><Text style={styles.tLabel}>Delivery</Text><Text style={styles.tValue}>+ ₹{deliveryNum.toFixed(2)}</Text></View> : null}
          {discountNum > 0 ? <View style={styles.tRow}><Text style={styles.tLabel}>Discount</Text><Text style={styles.tValue}>− ₹{discountNum.toFixed(2)}</Text></View> : null}
          <View style={[styles.tRow, styles.tTotal]}><Text style={styles.tTotalText}>Total</Text><Text style={styles.tTotalText}>₹{total.toFixed(2)}</Text></View>
        </View>

        <Text style={styles.label}>Payment</Text>
        <View style={styles.modes}>
          {(['Cash', 'UPI', 'Card'] as PaymentMode[]).map((m) => (
            <Pressable key={m} onPress={() => setMode(m)} style={[styles.mode, mode === m && styles.modeOn]}>
              <Text style={[styles.modeText, mode === m && styles.modeTextOn]}>{m}</Text>
            </Pressable>
          ))}
        </View>
        {mode === 'Cash' ? (
          <View style={styles.row2}>
            <View style={styles.flex}><Text style={styles.label}>Cash received</Text>{input(cashGiven, setCashGiven, `₹ ${total.toFixed(0)}`)}</View>
            <View style={[styles.flex, styles.changeBox]}>
              <Text style={styles.label}>Change to return</Text>
              <Text style={[styles.change, !!cashGiven && change < 0 && styles.changeShort]}>{cashGiven ? (change < 0 ? `Short ₹${(-change).toFixed(0)}` : `₹${change.toFixed(0)}`) : '—'}</Text>
            </View>
          </View>
        ) : null}
        {mode === 'UPI' ? (
          <View><Text style={styles.label}>Part paid in cash (optional)</Text>{input(upiCash, setUpiCash, '₹ 0')}</View>
        ) : null}
      </ScrollView>
      <Button
        title={`Confirm · ${mode} · ₹${total.toFixed(0)}`}
        disabled={!name.trim()}
        onPress={() =>
          onConfirm({
            customerName: name.trim(),
            customerMobile: mobile.trim() || undefined,
            deliveryCharge: deliveryNum,
            discount: discountNum,
            discountPercent: discountType === 'percent' && discountInput > 0 ? Math.min(discountInput, 100) : undefined,
            grandTotal: total,
            paymentMode: mode,
            cashCollected: mode === 'UPI' && num(upiCash) > 0 ? num(upiCash) : undefined,
            cashReceived: mode === 'Cash' && num(cashGiven) > 0 ? num(cashGiven) : undefined,
          })
        }
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 4 },
  row2: { flexDirection: 'row', gap: 10 },
  label: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1, color: colors.slate400 },
  labelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  input: { borderWidth: 2, borderColor: colors.slate200, borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: colors.slate900, backgroundColor: colors.white },
  toggle: { flexDirection: 'row', borderWidth: 1, borderColor: colors.slate200, borderRadius: 6, overflow: 'hidden' },
  toggleBtn: { paddingHorizontal: 10, paddingVertical: 2 },
  toggleOn: { backgroundColor: colors.orange600 },
  toggleText: { fontSize: 12, fontWeight: '800', color: colors.slate500 },
  toggleTextOn: { color: colors.white },
  totals: { backgroundColor: colors.slate50, borderRadius: radius.sm, padding: 12, gap: 4 },
  tRow: { flexDirection: 'row', justifyContent: 'space-between' },
  tLabel: { color: colors.slate500, fontSize: 14 },
  tValue: { color: colors.slate700, fontSize: 14 },
  tTotal: { borderTopWidth: 1, borderTopColor: colors.slate200, paddingTop: 6, marginTop: 2 },
  tTotalText: { fontSize: 17, fontWeight: '900', color: colors.slate900 },
  modes: { flexDirection: 'row', gap: 8 },
  mode: { flex: 1, paddingVertical: 14, borderRadius: radius.sm, borderWidth: 2, borderColor: colors.slate200, alignItems: 'center' },
  modeOn: { borderColor: colors.orange600, backgroundColor: colors.orange50 },
  modeText: { fontSize: 15, fontWeight: '800', color: colors.slate600 },
  modeTextOn: { color: colors.orange600 },
  changeBox: { justifyContent: 'flex-start' },
  change: { fontSize: 22, fontWeight: '900', color: colors.emerald700, paddingVertical: 8 },
  changeShort: { color: colors.rose600 },
});
