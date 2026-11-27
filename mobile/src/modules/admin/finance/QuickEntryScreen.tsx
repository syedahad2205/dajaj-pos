/**
 * Quick entry — log an expense in a few taps: amount, account it was paid
 * from, category, payee. Server: /api/finance/quick-entry/save (same rules as
 * the website; the payment-screenshot reader stays on the website for now).
 */
import React, { useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { istDateKey } from '@shared/dates';
import { Button } from '@/core/ui/components/Button';
import { financeApi } from '@/modules/admin/finance/api';
import { AdminPage, Card, Chips, Field } from '@/modules/admin/ui';

const METHODS = [
  { value: 'upi', label: 'UPI' },
  { value: 'cash', label: 'Cash' },
  { value: 'bank_transfer', label: 'Bank' },
  { value: 'card', label: 'Card' },
  { value: 'cheque', label: 'Cheque' },
] as const;

function Picker({ items, value, onChange }: { items: Array<{ id: string; name: string }>; value: string; onChange: (id: string) => void }) {
  return (
    <ScrollView horizontal={false} style={{ maxHeight: 220 }} nestedScrollEnabled>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {items.map((i) => (
          <Pressable key={i.id} onPress={() => onChange(i.id)} style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, borderWidth: 1, borderColor: value === i.id ? '#0f172a' : '#e2e8f0', backgroundColor: value === i.id ? '#0f172a' : '#fff' }}>
            <Text style={{ fontWeight: '700', color: value === i.id ? '#fff' : '#334155' }}>{i.name}</Text>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

export function QuickEntryScreen() {
  const qc = useQueryClient();
  const accounts = useQuery({ queryKey: ['fin-accounts'], queryFn: financeApi.accounts });
  const categories = useQuery({ queryKey: ['fin-categories', 'expense'], queryFn: financeApi.expenseCategories });
  const [amount, setAmount] = useState('');
  const [payee, setPayee] = useState('');
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [method, setMethod] = useState<string>('upi');
  const [notes, setNotes] = useState('');
  const [reference, setReference] = useState('');

  const save = useMutation({
    mutationFn: () => {
      const now = new Date();
      return financeApi.saveQuickEntry({
        amount: Number(amount),
        date: istDateKey(now),
        time: now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }),
        accountId,
        payee: payee.trim(),
        categoryId,
        paymentMethod: method,
        referenceNumber: reference.trim(),
        notes: notes.trim(),
      });
    },
    onSuccess: () => {
      Alert.alert('Saved', `₹${amount} expense recorded.`);
      setAmount('');
      setPayee('');
      setNotes('');
      setReference('');
      void qc.invalidateQueries({ queryKey: ['fin-txns'] });
      void qc.invalidateQueries({ queryKey: ['fin-accounts'] });
    },
    onError: (e) => Alert.alert('Could not save', e instanceof Error ? e.message : String(e)),
  });

  const activeAccounts = (accounts.data ?? []).filter((a) => a.status === 'active');
  const activeCategories = (categories.data ?? []).filter((c) => c.active);
  const ready = Number(amount) > 0 && !!accountId && !!categoryId;

  return (
    <AdminPage loading={accounts.isLoading || categories.isLoading} error={accounts.error ?? categories.error}>
      <Card title="Expense">
        <Field label="Amount (₹)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0" />
        <Field label="Paid to" value={payee} onChangeText={setPayee} placeholder="Vendor / person" />
        <Text style={{ fontSize: 11, fontWeight: '700', color: '#94a3b8', letterSpacing: 1, marginBottom: 4 }}>PAID BY</Text>
        <Chips options={METHODS.map((m) => ({ value: m.value as string, label: m.label }))} value={method} onChange={setMethod} />
      </Card>
      <Card title="Paid from account">
        <Picker items={activeAccounts} value={accountId} onChange={setAccountId} />
      </Card>
      <Card title="Category">
        <Picker items={activeCategories} value={categoryId} onChange={setCategoryId} />
      </Card>
      <Card title="Optional">
        <Field label="Reference / UTR" value={reference} onChangeText={setReference} placeholder="Transaction reference" />
        <Field label="Notes" value={notes} onChangeText={setNotes} placeholder="Anything to remember" />
      </Card>
      <Button title={save.isPending ? 'Saving…' : `Save expense${Number(amount) > 0 ? ` · ₹${amount}` : ''}`} disabled={!ready || save.isPending} onPress={() => save.mutate()} />
    </AdminPage>
  );
}
