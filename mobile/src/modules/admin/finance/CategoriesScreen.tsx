/** Expense and income categories with how often each is used. Server: /api/finance/{expense,income}-categories. */
import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { financeApi } from '@/modules/admin/finance/api';
import { AdminPage, Card, Chips, Row } from '@/modules/admin/ui';

export function CategoriesScreen() {
  const [kind, setKind] = useState<'expense' | 'income'>('expense');
  const q = useQuery({ queryKey: ['fin-categories', kind], queryFn: kind === 'expense' ? financeApi.expenseCategories : financeApi.incomeCategories });
  return (
    <AdminPage error={q.error} onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <Chips options={[{ value: 'expense', label: 'Expense' }, { value: 'income', label: 'Income' }]} value={kind} onChange={setKind} />
      <Card title={`${kind === 'expense' ? 'Expense' : 'Income'} categories`}>
        {(q.data ?? []).map((c) => (
          <Row key={c.id} label={c.name} sub={[c.description, c.active ? '' : 'inactive'].filter(Boolean).join(' · ') || undefined} value={`${c.transactionCount}`} tone={c.active ? undefined : 'muted'} />
        ))}
      </Card>
    </AdminPage>
  );
}
