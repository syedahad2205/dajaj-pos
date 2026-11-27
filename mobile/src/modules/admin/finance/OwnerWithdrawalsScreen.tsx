/** Owner withdrawals — profit taken out of the business (not an expense). Server: /api/finance/owner-withdrawals. */
import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { financeApi } from '@/modules/admin/finance/api';
import { AdminPage, Card, Empty, Row, rupees } from '@/modules/admin/ui';

export function OwnerWithdrawalsScreen() {
  const q = useQuery({ queryKey: ['fin-withdrawals'], queryFn: financeApi.ownerWithdrawals });
  const posted = (q.data ?? []).filter((w) => w.status === 'posted');
  const total = posted.reduce((s, w) => s + w.amount, 0);
  return (
    <AdminPage loading={q.isLoading} error={q.error} onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <Card title="Withdrawals">
        <Row label="Total withdrawn" value={rupees(total)} strong />
        {q.data && q.data.length === 0 ? <Empty text="No withdrawals yet." /> : null}
        {(q.data ?? []).map((w) => (
          <Row key={w.id} label={w.description || 'Withdrawal'} sub={`${w.date} · from ${w.fromAccountName ?? '—'}${w.status === 'void' ? ' · VOID' : ''}`} value={rupees(w.amount)} tone={w.status === 'void' ? 'muted' : undefined} />
        ))}
      </Card>
    </AdminPage>
  );
}
