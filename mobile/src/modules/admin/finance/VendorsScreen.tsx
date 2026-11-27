/** Vendors — suppliers, what was bought from each. Server: /api/finance/vendors. */
import React, { useState } from 'react';
import { TextInput } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { financeApi } from '@/modules/admin/finance/api';
import { AdminPage, Card, Row, rupees } from '@/modules/admin/ui';

export function VendorsScreen() {
  const q = useQuery({ queryKey: ['fin-vendors'], queryFn: financeApi.vendors });
  const [search, setSearch] = useState('');
  const list = (q.data ?? []).filter((v) => v.name.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <AdminPage loading={q.isLoading} error={q.error} onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <TextInput value={search} onChangeText={setSearch} placeholder="Search vendors" placeholderTextColor="#94a3b8" style={{ backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 }} />
      <Card title={`${list.length} vendors`}>
        {list.map((v) => (
          <Row
            key={v.id}
            label={v.name}
            sub={[v.phone, v.defaultExpenseCategoryName, `${v.transactionCount} entries`, v.active ? '' : 'inactive'].filter(Boolean).join(' · ')}
            value={rupees(v.totalPurchases)}
            tone={v.active ? undefined : 'muted'}
          />
        ))}
      </Card>
    </AdminPage>
  );
}
