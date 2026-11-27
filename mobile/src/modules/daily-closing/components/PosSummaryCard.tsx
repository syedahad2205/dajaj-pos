/**
 * "From POS bills" — the day's POS totals (voids excluded) as a cross-check,
 * with one tap to use the POS UPI total as UPI Sales. Admin / Manager only
 * (bills are staff-only); hidden when there are no POS bills.
 */
import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { apiCall } from '@/core/api/apiClient';
import { useAuthStore } from '@/core/auth/useAuthStore';
import { useConnectivityStore } from '@/core/connectivity/useConnectivityStore';
import { SummaryRow } from '@/core/ui/components/SummaryRow';
import { colors, radius, shadow } from '@/core/ui/theme/colors';
import { posIdToken } from '@/modules/pos/api';
import { useUpdateSales } from '@/modules/daily-closing/hooks/useUpdateSales';
import { formatCurrency } from '@/modules/daily-closing/utils/formatUtils';
import type { FinanceDailyClosing } from '@/modules/daily-closing/types';

interface PosDaySummary { billCount: number; voidCount: number; total: number; cash: number; upi: number; card: number; cashOnUpiBills: number }

export function PosSummaryCard({ date, closing, readonly }: { date: string; closing: FinanceDailyClosing | null; readonly: boolean }) {
  const role = useAuthStore((s) => s.user?.role);
  const isOnline = useConnectivityStore((s) => s.isOnline);
  const allowed = role === 'admin' || role === 'manager';
  const updateSales = useUpdateSales(date);

  const { data } = useQuery({
    queryKey: ['posSummary', date],
    enabled: allowed && isOnline,
    queryFn: async () => {
      const res = (await apiCall({ method: 'GET', path: `/pos/summary?date=${date}`, idToken: await posIdToken() })) as unknown as
        | { success: true; summary: PosDaySummary }
        | { success: false; message: string };
      if (!res.success) throw new Error(res.message);
      return res.summary;
    },
  });

  if (!allowed || !data || data.billCount + data.voidCount === 0) return null;
  const canUse = !readonly && !(closing?.locked ?? false) && data.upi > 0 && (closing?.upiSales ?? 0) !== data.upi;

  return (
    <View style={styles.card}>
      <Text style={styles.label}>From POS bills</Text>
      <Text style={styles.caption}>
        {data.billCount} bill{data.billCount === 1 ? '' : 's'}{data.voidCount ? ` · ${data.voidCount} void (not counted)` : ''}. A cross-check — counted cash and PhonePe stay the source of truth.
      </Text>
      <SummaryRow label="Cash" value={formatCurrency(data.cash + data.cashOnUpiBills)} />
      <SummaryRow label="UPI" value={formatCurrency(data.upi)} />
      <SummaryRow label="Card" value={formatCurrency(data.card)} />
      <SummaryRow label="Total billed" value={formatCurrency(data.total)} bold />
      {canUse ? (
        <Pressable style={styles.btn} disabled={updateSales.isPending} onPress={() => updateSales.mutate({ upiSales: data.upi })}>
          <Text style={styles.btnText}>Use POS UPI ({formatCurrency(data.upi)}) as UPI Sales</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.white, borderRadius: radius.card, borderWidth: 1, borderColor: colors.orange200, padding: 20, ...shadow.card },
  label: { fontSize: 11, fontWeight: '700', letterSpacing: 2, textTransform: 'uppercase', color: colors.orange600, marginBottom: 4 },
  caption: { fontSize: 12, color: colors.slate400, marginBottom: 8 },
  btn: { marginTop: 10, borderWidth: 1, borderColor: colors.orange200, backgroundColor: colors.orange50, borderRadius: radius.sm, paddingVertical: 10, alignItems: 'center' },
  btnText: { color: colors.orange600, fontWeight: '700', fontSize: 13 },
});
