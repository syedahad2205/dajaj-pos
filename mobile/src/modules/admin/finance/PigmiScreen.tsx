/** Pigmi — every Pigmi deposit from Daily Closing, and the all-time total. Server: /api/finance/closing. */
import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { istDateKey } from '@shared/dates';
import { financeApi } from '@/modules/admin/finance/api';
import { AdminPage, Card, Empty, Row, Stat, StatGrid, rupees } from '@/modules/admin/ui';

export function PigmiScreen() {
  const q = useQuery({ queryKey: ['fin-pigmi'], queryFn: () => financeApi.closings('2000-01-01', istDateKey()) });
  const rows = (q.data ?? [])
    .map((c) => ({ date: c.date, amount: c.deposits.filter((d) => d.type === 'pigmi').reduce((s, d) => s + d.amount, 0) }))
    .filter((r) => r.amount > 0);
  const total = rows.reduce((s, r) => s + r.amount, 0);
  return (
    <AdminPage loading={q.isLoading} error={q.error} onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <StatGrid>
        <Stat label="All-time Pigmi" value={rupees(total)} />
        <Stat label="Days" value={String(rows.length)} />
      </StatGrid>
      <Card title="Deposits">
        {rows.length === 0 && !q.isLoading ? <Empty text="No Pigmi deposits recorded yet." /> : null}
        {rows.map((r) => <Row key={r.date} label={r.date} value={rupees(r.amount)} />)}
      </Card>
    </AdminPage>
  );
}
