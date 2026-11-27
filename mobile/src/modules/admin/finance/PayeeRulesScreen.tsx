/** Quick entry rules — payee → category, so known payees are categorised automatically. Server: /api/finance/quick-entry/payee-rules. */
import React, { useState } from 'react';
import { Alert, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/core/ui/components/Button';
import { financeApi } from '@/modules/admin/finance/api';
import { AdminPage, Card, Chips, Field, Row, SmallButton } from '@/modules/admin/ui';

export function PayeeRulesScreen() {
  const qc = useQueryClient();
  const rules = useQuery({ queryKey: ['fin-payee-rules'], queryFn: financeApi.payeeRules });
  const cats = useQuery({ queryKey: ['fin-categories', 'expense'], queryFn: financeApi.expenseCategories });
  const [payee, setPayee] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const done = () => void qc.invalidateQueries({ queryKey: ['fin-payee-rules'] });
  const fail = (e: unknown) => Alert.alert('Failed', e instanceof Error ? e.message : String(e));
  const add = useMutation({ mutationFn: () => financeApi.addPayeeRule(payee.trim(), categoryId), onSuccess: () => { setPayee(''); done(); }, onError: fail });
  const toggle = useMutation({ mutationFn: (r: { id: string; active: boolean }) => financeApi.updatePayeeRule(r.id, { active: !r.active }), onSuccess: done, onError: fail });

  return (
    <AdminPage loading={rules.isLoading} error={rules.error} onRefresh={() => void rules.refetch()} refreshing={rules.isRefetching}>
      <Card title="Rules">
        {(rules.data ?? []).map((r) => (
          <View key={r.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Row label={r.payeeLabel} sub={`→ ${r.categoryName}`} tone={r.active ? undefined : 'muted'} />
            </View>
            <SmallButton title={r.active ? 'Turn off' : 'Turn on'} onPress={() => toggle.mutate(r)} />
          </View>
        ))}
      </Card>
      <Card title="Add a rule">
        <Field label="Payee" value={payee} onChangeText={setPayee} placeholder="e.g. Fayeeq MH" />
        <Chips options={(cats.data ?? []).filter((c) => c.active).map((c) => ({ value: c.id, label: c.name }))} value={categoryId} onChange={setCategoryId} />
        <View style={{ height: 10 }} />
        <Button title={add.isPending ? 'Saving…' : 'Add rule'} disabled={!payee.trim() || !categoryId || add.isPending} onPress={() => add.mutate()} />
      </Card>
    </AdminPage>
  );
}
