/** Profit & loss for a period: revenue by source, expense by category, net. Server: /api/finance/reports/pnl. */
import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { presetRange } from '@shared/dates';
import { financeApi } from '@/modules/admin/finance/api';
import { AdminPage, Card, Chips, Row, Stat, StatGrid, rupees } from '@/modules/admin/ui';

type Period = '7d' | 'month' | '30d';

export function ReportsScreen() {
  const [period, setPeriod] = useState<Period>('month');
  const r = presetRange(period);
  const q = useQuery({ queryKey: ['fin-pnl', r.from, r.to], queryFn: () => financeApi.pnl(r.from, r.to) });
  const s = q.data?.summary;
  const b = s?.revenueBreakdown;
  return (
    <AdminPage error={q.error} onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <Chips<Period> options={[{ value: '7d', label: '7 days' }, { value: 'month', label: 'This month' }, { value: '30d', label: '30 days' }]} value={period} onChange={setPeriod} />
      {s && b ? (
        <>
          <StatGrid>
            <Stat label="Revenue" value={rupees(s.totalRevenue)} />
            <Stat label="Expense" value={rupees(s.totalExpense)} />
            <Stat label="Net profit" value={rupees(s.netPnl)} tone={s.netPnl < 0 ? 'bad' : 'good'} />
            <Stat label="Days closed" value={`${s.closedDays}${s.draftDays ? ` (+${s.draftDays} draft)` : ''}`} />
          </StatGrid>
          <Card title="Revenue by source">
            <Row label="Cash sales" value={rupees(b.cashSales)} />
            <Row label="UPI" value={rupees(b.upi)} />
            <Row label="Pigmi" value={rupees(b.pigmi)} />
            <Row label="Zomato (settled)" value={rupees(b.zomato)} />
            <Row label="Swiggy (settled)" value={rupees(b.swiggy)} />
            <Row label="Other income" value={rupees(b.otherIncome)} />
            <Row label="Ledger income" value={rupees(b.ledgerIncome)} />
          </Card>
          <Card title="Expense by category">
            {s.expenseByCategory.map((x) => <Row key={x.label} label={x.label} value={rupees(x.amount)} />)}
          </Card>
          {s.ownerWithdrawals !== undefined ? (
            <Card title="Owner">
              <Row label="Withdrawn" value={rupees(s.ownerWithdrawals)} />
              <Row label="Kept in business" value={rupees(s.retainedProfit)} strong />
            </Card>
          ) : null}
          {s.juiceLab.days ? (
            <Card title="Juice Lab (not our revenue)">
              <Row label="Sold" value={rupees(s.juiceLab.revenue)} />
              <Row label="Collected" value={rupees(s.juiceLab.collected)} />
              <Row label="Pending" value={rupees(s.juiceLab.pending)} />
            </Card>
          ) : null}
        </>
      ) : null}
    </AdminPage>
  );
}
