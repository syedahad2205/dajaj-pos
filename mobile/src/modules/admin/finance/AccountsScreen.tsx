/** Accounts with balances; tap one for its statement (debit/credit/running balance). Server: /api/finance/accounts. */
import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { presetRange } from '@shared/dates';
import { financeApi, type Account } from '@/modules/admin/finance/api';
import { AdminPage, Card, Chips, Empty, Row, SmallButton, rupees } from '@/modules/admin/ui';

type Period = '7d' | 'month' | '30d';

export function AccountsScreen() {
  const accounts = useQuery({ queryKey: ['fin-accounts'], queryFn: financeApi.accounts });
  const [open, setOpen] = useState<Account | null>(null);
  const [period, setPeriod] = useState<Period>('month');
  const range = presetRange(period);
  const statement = useQuery({
    queryKey: ['fin-statement', open?.id, range.from, range.to],
    queryFn: () => financeApi.statement(open!.id, range.from, range.to),
    enabled: !!open,
  });

  if (open) {
    const s = statement.data;
    return (
      <AdminPage error={statement.error} onRefresh={() => void statement.refetch()} refreshing={statement.isRefetching}>
        <SmallButton title="‹ All accounts" onPress={() => setOpen(null)} />
        <Chips<Period> options={[{ value: '7d', label: '7 days' }, { value: 'month', label: 'This month' }, { value: '30d', label: '30 days' }]} value={period} onChange={setPeriod} />
        <Card title={open.name}>
          {s ? (
            <>
              <Row label="Opening balance" value={rupees(s.openingBalance, 2)} />
              <Row label="Money in" value={rupees(s.totalCredits, 2)} tone="good" />
              <Row label="Money out" value={rupees(s.totalDebits, 2)} />
              <Row label="Closing balance" value={rupees(s.closingBalance, 2)} strong />
            </>
          ) : null}
        </Card>
        <Card title="Entries">
          {s && s.rows.length === 0 ? <Empty text="No entries in this period." /> : null}
          {(s?.rows ?? []).map((r) => (
            <Row
              key={r.transactionId + r.date + r.time}
              label={r.label}
              sub={`${r.date} ${r.time}${r.remarks ? ` · ${r.remarks}` : ''} · bal ${rupees(r.runningBalance)}`}
              value={r.credit ? `+${rupees(r.credit)}` : `−${rupees(r.debit)}`}
              tone={r.credit ? 'good' : undefined}
            />
          ))}
        </Card>
      </AdminPage>
    );
  }

  return (
    <AdminPage loading={accounts.isLoading} error={accounts.error} onRefresh={() => void accounts.refetch()} refreshing={accounts.isRefetching}>
      <Card title="Accounts">
        {(accounts.data ?? []).map((a) => (
          <Row key={a.id} label={a.name} sub={`${a.type}${a.status !== 'active' ? ` · ${a.status}` : ''}`} value={rupees(a.currentBalance, 2)} onPress={() => setOpen(a)} />
        ))}
      </Card>
    </AdminPage>
  );
}
