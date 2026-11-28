/** Accounts with balances; tap one for its statement (debit/credit/running balance). Server: /api/finance/accounts. */
import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { financeApi, type Account } from '@/modules/admin/finance/api';
import { AdminPage, Card, Row, SmallButton, rupees } from '@/modules/admin/ui';
import { CustomRangeRow, PeriodDropdown, usePeriod } from '@/core/ui/components/PeriodFilter';
import { PassbookTable } from '@/modules/admin/finance/PassbookTable';

export function AccountsScreen() {
  const accounts = useQuery({ queryKey: ['fin-accounts'], queryFn: financeApi.accounts });
  const [open, setOpen] = useState<Account | null>(null);
  const periodState = usePeriod('month');
  const range = periodState.range;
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
        <PeriodDropdown state={periodState} />
        <CustomRangeRow state={periodState} />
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
        <Card title="Entries · newest first">{s ? <PassbookTable statement={s} /> : null}</Card>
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
