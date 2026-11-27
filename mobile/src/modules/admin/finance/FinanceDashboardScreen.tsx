/** Finance dashboard — today, balances and this month. Server: /api/finance/dashboard. */
import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { financeApi } from '@/modules/admin/finance/api';
import { AdminPage, Card, Row, Stat, StatGrid, rupees } from '@/modules/admin/ui';

export function FinanceDashboardScreen() {
  const q = useQuery({ queryKey: ['fin-dashboard'], queryFn: financeApi.dashboard });
  const c = q.data?.cards;
  return (
    <AdminPage loading={q.isLoading} error={q.error} onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      {c ? (
        <>
          <Card title="Today">
            <StatGrid>
              <Stat label="Revenue" value={rupees(c.todayTotalRevenue)} />
              <Stat label="Profit" value={rupees(c.todayProfit)} tone={c.todayProfit < 0 ? 'bad' : 'good'} />
              <Stat label="Cash revenue" value={rupees(c.todayCashRevenue)} />
              <Stat label="Cash expense" value={rupees(c.todayCashExpense)} />
            </StatGrid>
            <Row label="Pigmi deposit" value={rupees(c.todayPigmiDeposit)} />
          </Card>
          <Card title="Balances">
            <Row label="Cash on hand" value={rupees(c.cashOnHand)} strong />
            <Row label="Bank" value={rupees(c.bankBalance)} />
            <Row label="Pigmi" value={rupees(c.pigmiBalance)} />
            <Row label="Pending Zomato/Swiggy settlements" value={rupees(c.pendingSettlements)} />
          </Card>
          <Card title="This month">
            <StatGrid>
              <Stat label="Revenue" value={rupees(c.monthlyRevenue)} />
              <Stat label="Expense" value={rupees(c.monthlyExpense)} />
              <Stat label="Profit" value={rupees(c.monthlyProfit)} tone={c.monthlyProfit < 0 ? 'bad' : 'good'} />
              {c.monthlyRetainedProfit !== undefined ? <Stat label="Kept in business" value={rupees(c.monthlyRetainedProfit)} /> : null}
            </StatGrid>
            {c.monthlyWithdrawn !== undefined ? <Row label="Owner withdrawals" value={rupees(c.monthlyWithdrawn)} /> : null}
          </Card>
          <Card title="Top expenses this month">
            {(q.data?.topExpenseCategories ?? []).slice(0, 8).map((x) => <Row key={x.label} label={x.label} value={rupees(x.amount)} />)}
          </Card>
          <Card title="Income sources this month">
            {(q.data?.incomeSources ?? []).map((x) => <Row key={x.label} label={x.label} value={rupees(x.amount)} />)}
          </Card>
        </>
      ) : null}
    </AdminPage>
  );
}
