/**
 * Juice Lab — sold through our till/UPI but kept out of DAJAJ revenue.
 * Mirrors the web section: Revenue + Collected (cash); Pending (paid out of
 * UPI) = Revenue − Collected. Saves through the same sales mutation as
 * Today's Sales (online PATCH or offline queue), only when a value changed.
 */
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, StyleSheet } from 'react-native';
import type { FinanceDailyClosing } from '@/modules/daily-closing/types';
import { useUpdateSales } from '@/modules/daily-closing/hooks/useUpdateSales';
import { trackSalesSave } from '@/modules/daily-closing/salesPendingSave';
import { KeyboardDoneBar } from '@/core/ui/components/KeyboardDoneBar';
import { formatCurrency } from '@/modules/daily-closing/utils/formatUtils';
import { colors, radius, shadow } from '@/core/ui/theme/colors';

interface Props { date: string; closing: FinanceDailyClosing | null; readonly: boolean; }

type Key = 'juiceLabRevenue' | 'juiceLabCollected';
const KB_ID = 'juice-lab-kb';

export function JuiceLabSection({ date, closing, readonly }: Props) {
  const updateSales = useUpdateSales(date);
  const revenue0 = closing?.juiceLabRevenue ?? 0;
  const collected0 = closing?.juiceLabCollected ?? 0;
  const [fields, setFields] = useState({ juiceLabRevenue: String(revenue0), juiceLabCollected: String(collected0) });
  const saved = useRef({ juiceLabRevenue: revenue0, juiceLabCollected: collected0 });

  useEffect(() => {
    setFields({ juiceLabRevenue: String(revenue0), juiceLabCollected: String(collected0) });
    saved.current = { juiceLabRevenue: revenue0, juiceLabCollected: collected0 };
  }, [revenue0, collected0]);

  function handleBlur(key: Key) {
    const val = parseFloat(fields[key].trim());
    if (!Number.isFinite(val) || val === saved.current[key]) {
      setFields((f) => ({ ...f, [key]: String(saved.current[key]) }));
      return;
    }
    trackSalesSave(
      updateSales.mutateAsync({ [key]: val }, { onSuccess: () => { saved.current = { ...saved.current, [key]: val }; } }),
    );
  }

  const revenue = parseFloat(fields.juiceLabRevenue) || 0;
  const collected = parseFloat(fields.juiceLabCollected) || 0;
  const pending = Math.max(0, Math.round((revenue - collected) * 100) / 100);
  const editable = !readonly && !(closing?.locked ?? false);

  const field = (key: Key, label: string) => (
    <View style={styles.col}>
      <Text style={styles.label}>{label}</Text>
      {editable ? (
        <TextInput
          style={styles.input}
          value={fields[key]}
          onChangeText={(v) => setFields((f) => ({ ...f, [key]: v }))}
          onBlur={() => handleBlur(key)}
          keyboardType="decimal-pad"
          inputAccessoryViewID={KB_ID}
        />
      ) : (
        <Text style={styles.readonly}>{formatCurrency(parseFloat(fields[key]) || 0)}</Text>
      )}
    </View>
  );

  return (
    <View style={styles.card}>
      <KeyboardDoneBar nativeID={KB_ID} />
      <Text style={styles.sectionLabel}>Juice Lab</Text>
      <Text style={styles.caption}>Kept out of our revenue. Enter today's Juice Lab sales and how much they took in cash.</Text>
      <View style={styles.row}>
        {field('juiceLabRevenue', 'Revenue')}
        {field('juiceLabCollected', 'Collected (cash)')}
        <View style={styles.col}>
          <Text style={styles.label}>Pending (UPI)</Text>
          <Text style={styles.readonly}>{formatCurrency(pending)}</Text>
        </View>
      </View>
      {collected > revenue ? <Text style={styles.error}>Collected can't be more than Juice Lab revenue.</Text> : null}
      {revenue > 0 && collected <= revenue ? (
        <Text style={styles.caption}>
          {collected > 0 ? `${formatCurrency(collected)} taken from the drawer. ` : ''}
          {pending > 0 ? `${formatCurrency(pending)} paid to Juice Lab from UPI.` : ''}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.white, borderRadius: radius.card, borderWidth: 1, borderColor: '#d9f99d', padding: 20, ...shadow.card },
  sectionLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 2, textTransform: 'uppercase', color: '#4d7c0f', marginBottom: 4 },
  caption: { fontSize: 12, color: colors.slate400, marginBottom: 8 },
  row: { flexDirection: 'row', gap: 8 },
  col: { flex: 1, gap: 4 },
  label: { fontSize: 12, fontWeight: '600', color: colors.slate500 },
  input: {
    backgroundColor: colors.slate50, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.slate200,
    padding: 8, fontSize: 15, textAlign: 'right', color: colors.slate900, fontVariant: ['tabular-nums'],
  },
  readonly: { fontSize: 15, fontWeight: '600', color: colors.slate900, paddingVertical: 8, textAlign: 'right' },
  error: { color: colors.rose600, fontSize: 12, marginTop: 6 },
});
