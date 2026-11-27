/** Defaults — which account each automatic posting goes to. Server: /api/finance/defaults. */
import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { financeApi } from '@/modules/admin/finance/api';
import { AdminPage, Card, Row } from '@/modules/admin/ui';

export function DefaultsScreen() {
  const q = useQuery({ queryKey: ['fin-defaults'], queryFn: financeApi.defaults });
  return (
    <AdminPage loading={q.isLoading} error={q.error} onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <Card title="Default accounts">
        {(q.data ?? []).map((d) => (
          <Row key={d.id} label={d.eventName} sub={d.description || undefined} value={d.destinationAccountName ?? 'Not set'} tone={d.isActive ? undefined : 'muted'} />
        ))}
      </Card>
    </AdminPage>
  );
}
