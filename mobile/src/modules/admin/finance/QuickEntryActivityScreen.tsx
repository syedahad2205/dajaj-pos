/** Quick entry activity — what was entered, by whom. Server: /api/finance/quick-entry/activity. */
import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { financeApi, fsTime } from '@/modules/admin/finance/api';
import { AdminPage, Card, Row } from '@/modules/admin/ui';

export function QuickEntryActivityScreen() {
  const q = useQuery({ queryKey: ['fin-qe-activity'], queryFn: financeApi.quickEntryActivity });
  return (
    <AdminPage loading={q.isLoading} error={q.error} onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <Card title="Recent activity">
        {(q.data ?? []).map((l) => {
          const amount = typeof l.detail?.amount === 'number' ? ` · ₹${l.detail.amount}` : '';
          return <Row key={l.id} label={l.action.replace(/_/g, ' ')} sub={`${l.userName} · ${fsTime(l.timestamp)}${amount}`} />;
        })}
      </Card>
    </AdminPage>
  );
}
