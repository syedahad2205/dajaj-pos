/**
 * Locks — which Daily Closing days are closed (locked), reopen one with a
 * reason, or backfill a day's ledger postings. Server: /api/finance/closing.
 */
import React, { useState } from 'react';
import { Alert, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { presetRange } from '@shared/dates';
import { Modal } from '@/core/ui/components/Modal';
import { Button } from '@/core/ui/components/Button';
import { financeApi, type ClosingRow } from '@/modules/admin/finance/api';
import { AdminPage, Card, Chips, Field, Row, SmallButton, rupees } from '@/modules/admin/ui';

type Period = '7d' | 'month' | '30d';

export function LocksScreen() {
  const qc = useQueryClient();
  const [period, setPeriod] = useState<Period>('30d');
  const r = presetRange(period);
  const q = useQuery({ queryKey: ['fin-closings', r.from, r.to], queryFn: () => financeApi.closings(r.from, r.to) });
  const [reopen, setReopen] = useState<ClosingRow | null>(null);
  const [reason, setReason] = useState('');
  const done = () => void qc.invalidateQueries({ queryKey: ['fin-closings'] });
  const fail = (e: unknown) => Alert.alert('Failed', e instanceof Error ? e.message : String(e));

  const doReopen = useMutation({ mutationFn: () => financeApi.reopenClosing(reopen!.date, reason.trim()), onSuccess: () => { setReopen(null); setReason(''); done(); }, onError: fail });
  const backfill = useMutation({ mutationFn: (date: string) => financeApi.backfillClosing(date), onSuccess: done, onError: fail });

  return (
    <AdminPage error={q.error} onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <Chips<Period> options={[{ value: '7d', label: '7 days' }, { value: 'month', label: 'This month' }, { value: '30d', label: '30 days' }]} value={period} onChange={setPeriod} />
      <Card title="Daily Closings">
        {(q.data ?? []).map((c) => (
          <View key={c.date}>
            <Row
              label={c.date}
              sub={`${c.locked ? `Closed${c.closingTime ? ` ${c.closingTime}` : ''}${c.closedByName ? ` by ${c.closedByName}` : ''}` : 'Not yet closed'}${c.reopenCount ? ` · reopened ${c.reopenCount}×` : ''}`}
              value={rupees(c.totalRevenue)}
              tone={c.locked ? undefined : 'muted'}
            />
            {c.locked || c.needsBackfill ? (
              <View style={{ flexDirection: 'row', gap: 8, paddingVertical: 4 }}>
                {c.locked ? <SmallButton title="Reopen" onPress={() => { setReopen(c); setReason(''); }} /> : null}
                {c.needsBackfill ? <SmallButton title="Backfill" onPress={() => backfill.mutate(c.date)} disabled={backfill.isPending} /> : null}
              </View>
            ) : null}
          </View>
        ))}
      </Card>
      <Modal visible={!!reopen} title={`Reopen ${reopen?.date ?? ''}?`} onClose={() => setReopen(null)}>
        <Field label="Reason" value={reason} onChangeText={setReason} placeholder="Why does this day need changes?" />
        <Button title={doReopen.isPending ? 'Reopening…' : 'Reopen day'} disabled={!reason.trim() || doReopen.isPending} onPress={() => doReopen.mutate()} />
      </Modal>
    </AdminPage>
  );
}
