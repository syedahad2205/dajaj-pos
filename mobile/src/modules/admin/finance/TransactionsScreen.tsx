/**
 * Transactions — every Finance entry: filter by period and type, search,
 * open one to see details, void it with a reason. New entries are made in
 * Quick entry. Server: /api/finance/transactions.
 */
import React, { useState } from 'react';
import { Alert, Text, TextInput, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { presetRange } from '@shared/dates';
import { Modal } from '@/core/ui/components/Modal';
import { Button } from '@/core/ui/components/Button';
import { financeApi, type Txn, type TxnType } from '@/modules/admin/finance/api';
import { AdminPage, Card, Chips, Empty, Field, Row, SmallButton, rupees } from '@/modules/admin/ui';
import { useCan } from '@/core/auth/permissions';

type Period = 'today' | 'yesterday' | '7d' | 'month' | '30d';
const TYPE_LABEL: Record<TxnType, string> = { income: 'Income', expense: 'Expense', transfer: 'Transfer', owner_withdrawal: 'Owner withdrawal' };

export function TransactionsScreen() {
  const canEdit = useCan('transactions', 'write');
  const canWithdraw = useCan('ownerWithdrawals', 'write');
  const qc = useQueryClient();
  const [period, setPeriod] = useState<Period>('7d');
  const [type, setType] = useState<TxnType | 'all'>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<Txn | null>(null);
  const [reason, setReason] = useState('');
  const range = presetRange(period);

  const q = useQuery({
    queryKey: ['fin-txns', range.from, range.to, type, search, page],
    queryFn: () => financeApi.transactions({ dateFrom: range.from, dateTo: range.to, type: type === 'all' ? undefined : type, search: search.trim() || undefined, page }),
  });
  const voidTxn = useMutation({
    mutationFn: () => financeApi.voidTransaction(open!.id, reason.trim()),
    onSuccess: () => {
      setOpen(null);
      setReason('');
      void qc.invalidateQueries({ queryKey: ['fin-txns'] });
    },
    onError: (e) => Alert.alert('Could not void', e instanceof Error ? e.message : String(e)),
  });

  const signed = (t: Txn) => (t.type === 'income' ? '+' : t.type === 'transfer' ? '' : '−') + rupees(t.amount);

  return (
    <AdminPage error={q.error} onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <Chips<Period>
        options={[{ value: 'today', label: 'Today' }, { value: 'yesterday', label: 'Yesterday' }, { value: '7d', label: '7 days' }, { value: 'month', label: 'This month' }, { value: '30d', label: '30 days' }]}
        value={period}
        onChange={(v) => { setPeriod(v); setPage(1); }}
      />
      <Chips<TxnType | 'all'>
        options={[{ value: 'all', label: 'All' }, { value: 'expense', label: 'Expense' }, { value: 'income', label: 'Income' }, { value: 'transfer', label: 'Transfer' }, { value: 'owner_withdrawal', label: 'Withdrawal' }]}
        value={type}
        onChange={(v) => { setType(v); setPage(1); }}
      />
      <TextInput
        value={search}
        onChangeText={(v) => { setSearch(v); setPage(1); }}
        placeholder="Search description, vendor, category…"
        placeholderTextColor="#94a3b8"
        style={{ backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 }}
      />
      <Card title={q.data ? `${q.data.total} entries` : 'Loading…'}>
        {q.data && q.data.transactions.length === 0 ? <Empty text="Nothing in this period." /> : null}
        {(q.data?.transactions ?? []).map((t) => (
          <Row
            key={t.id}
            label={t.description || t.categoryName || TYPE_LABEL[t.type]}
            sub={`${t.date} ${t.time} · ${t.categoryName ?? TYPE_LABEL[t.type]}${t.vendorName ? ` · ${t.vendorName}` : ''}${t.status === 'void' ? ' · VOID' : ''}${t.autoPosted ? ' · Auto' : ''}`}
            value={signed(t)}
            tone={t.status === 'void' ? 'muted' : t.type === 'income' ? 'good' : undefined}
            onPress={() => { setOpen(t); setReason(''); }}
          />
        ))}
        {q.data && q.data.totalPages > 1 ? (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
            <SmallButton title="‹ Newer" disabled={page <= 1} onPress={() => setPage((p) => p - 1)} />
            <Text style={{ color: '#64748b' }}>Page {q.data.page} of {q.data.totalPages}</Text>
            <SmallButton title="Older ›" disabled={page >= q.data.totalPages} onPress={() => setPage((p) => p + 1)} />
          </View>
        ) : null}
      </Card>

      <Modal visible={!!open} title={open ? TYPE_LABEL[open.type] : ''} onClose={() => setOpen(null)}>
        {open ? (
          <View>
            <Row label="Amount" value={signed(open)} strong />
            <Row label="Date" value={`${open.date} ${open.time}`} />
            {open.categoryName ? <Row label="Category" value={[open.categoryName, open.subcategoryName].filter(Boolean).join(' › ')} /> : null}
            {open.vendorName ? <Row label="Vendor" value={open.vendorName} /> : null}
            {open.fromAccountName ? <Row label="From" value={open.fromAccountName} /> : null}
            {open.toAccountName ? <Row label="To" value={open.toAccountName} /> : null}
            {open.paymentMethod ? <Row label="Paid by" value={open.paymentMethod} /> : null}
            {open.description ? <Row label="Description" value={open.description} /> : null}
            {open.remarks ? <Row label="Remarks" value={open.remarks} /> : null}
            {open.referenceNumber ? <Row label="Reference" value={open.referenceNumber} /> : null}
            <Row label="Entered by" value={open.createdByName} />
            {open.status === 'posted' && !open.autoPosted && canEdit && (open.type !== 'owner_withdrawal' || canWithdraw) ? (
              <View style={{ marginTop: 12 }}>
                <Field label="Void reason" value={reason} onChangeText={setReason} placeholder="Why is this entry wrong?" />
                <Button title={voidTxn.isPending ? 'Voiding…' : 'Void this entry'} variant="danger" disabled={!reason.trim() || voidTxn.isPending} onPress={() => voidTxn.mutate()} />
              </View>
            ) : (
              <Text style={{ color: '#64748b', marginTop: 10 }}>{open.status === 'void' ? 'This entry is void.' : open.autoPosted ? 'Made automatically — change it at its source (e.g. Daily Closing).' : 'View only.'}</Text>
            )}
          </View>
        ) : null}
      </Modal>
    </AdminPage>
  );
}
