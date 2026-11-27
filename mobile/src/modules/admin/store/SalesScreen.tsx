/** Item sales for a day, by category and by variant. Data: POS bills API; totals: shared/pos/salesSummary. */
import React, { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { istDateKey, shiftDateKey } from '@shared/dates';
import { summarizeSales } from '@shared/pos/salesSummary';
import { fetchBills } from '@/modules/pos/api';
import { AdminPage, Card, Chips, Row, Stat, StatGrid, rupees } from '@/modules/admin/ui';

export function SalesScreen() {
  const today = istDateKey();
  const [day, setDay] = useState(today);
  const [view, setView] = useState<'category' | 'variant'>('category');
  const q = useQuery({ queryKey: ['posBills', day], queryFn: () => fetchBills(day) });
  const s = useMemo(() => summarizeSales((q.data ?? []).filter((b) => b.status !== 'void')), [q.data]);

  return (
    <AdminPage error={q.error} onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Pressable hitSlop={12} onPress={() => setDay((d) => shiftDateKey(d, -1))}><Text style={{ fontSize: 26, fontWeight: '800' }}>‹</Text></Pressable>
        <Pressable onPress={() => setDay(today)}><Text style={{ fontSize: 16, fontWeight: '800' }}>{day === today ? 'Today' : day}</Text></Pressable>
        <Pressable hitSlop={12} disabled={day === today} onPress={() => setDay((d) => shiftDateKey(d, 1))}><Text style={{ fontSize: 26, fontWeight: '800', opacity: day === today ? 0.3 : 1 }}>›</Text></Pressable>
      </View>
      <StatGrid>
        <Stat label="Items sold" value={String(s.totalQty)} />
        <Stat label="Revenue" value={rupees(s.totalRevenue)} />
      </StatGrid>
      <Chips options={[{ value: 'category', label: 'By category' }, { value: 'variant', label: 'By item' }]} value={view} onChange={setView} />
      <Card>
        {view === 'category'
          ? s.categories.map((c) => (
              <View key={c.category}>
                <Row label={c.category} value={`${c.qty} · ${rupees(c.revenue)}`} strong />
                {c.variants.map((v) => <Row key={v.variant} label={`   ${v.variant}`} value={`${v.qty} · ${rupees(v.revenue)}`} />)}
              </View>
            ))
          : s.variants.map((v) => <Row key={v.category + v.variant} label={v.variant} sub={v.category} value={`${v.qty} · ${rupees(v.revenue)}`} />)}
      </Card>
    </AdminPage>
  );
}
