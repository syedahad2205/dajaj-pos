/** Audit log — every Finance change, who made it and when. Server: /api/finance/audit-logs. */
import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { financeApi, fsTime } from '@/modules/admin/finance/api';
import { AdminPage, Card, Row } from '@/modules/admin/ui';

export function AuditLogScreen() {
  const q = useQuery({ queryKey: ['fin-audit'], queryFn: financeApi.auditLogs });
  return (
    <AdminPage loading={q.isLoading} error={q.error} onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <Card title="Recent changes">
        {(q.data ?? []).map((l) => (
          <Row key={l.id} label={`${l.action} · ${l.entityLabel}`} sub={`${l.module} · ${l.userName} · ${fsTime(l.timestamp)}${l.reason ? ` · ${l.reason}` : ''}`} />
        ))}
      </Card>
    </AdminPage>
  );
}
