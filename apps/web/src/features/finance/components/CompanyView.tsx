'use client';

import { COST_KINDS, COST_LABELS, type CompanyReportDto, type CostKind } from '@edhas/contracts';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DataState } from '@/components/ui/DataState';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Input } from '@/components/ui/Input';
import { StatTile } from '@/components/ui/StatTile';
import { companyApi } from '@/lib/api/endpoints/finance';
import { toErrorState } from '@/lib/api/toErrorState';
import { istDate } from '@/lib/dates';
import { financialYearOf } from '@/lib/financial-year';
import { formatMoney } from '@/lib/format';
import { authedQueryOptions } from '@/lib/query/factory';
import { keys, staleTime } from '@/lib/query/keys';
import { useFinancialYear } from '@/lib/useFinancialYear';
import { companySheets, downloadSheets } from '../lib/finance';
import { CompanyCharts, monthName } from './CompanyCharts';

/** The screen each cost is recorded on. */
const SOURCE: Record<CostKind, string> = { SALARY: '/payroll', TADA: '/expenses', GIFT: '/doctor-gifts', SERVICE: '/doctor-services', SAMPLE: '/sample-requests', OTHER: '/company-expenses' };

/** Net profit of the company: profit on product sales, less salary, TA/DA, gifts, services, samples and other bills. */
export function CompanyView() {
  const { year } = useFinancialYear();
  const fy = year ?? financialYearOf(istDate());
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const range = { fromMonth: from || `${fy}-04`, toMonth: to || `${fy + 1}-03` };
  const query = useQuery(authedQueryOptions({ queryKey: keys.purchases.company(range), fetch: (token, signal) => companyApi.report(token, range, signal), staleTime: staleTime.live }));
  const r = query.data;

  return (
    <>
      <div data-print-hide className="my-4 flex flex-wrap items-center gap-3">
        <Input type="month" aria-label="From month" value={range.fromMonth} onChange={(e) => setFrom(e.target.value)} className="w-44" />
        <Input type="month" aria-label="To month" value={range.toMonth} onChange={(e) => setTo(e.target.value)} className="w-44" />
        <div className="ml-auto flex gap-2">
          <Button variant="secondary" disabled={!r} onClick={() => r && void downloadSheets(companySheets(r), `company-profit-loss-${range.fromMonth}-to-${range.toMonth}.xlsx`)}>Download Excel</Button>
          <Button variant="secondary" disabled={!r} onClick={() => window.print()}>Print or save as PDF</Button>
        </div>
      </div>
      <h2 className="mb-3 hidden text-lg font-semibold print:block">{`Profit and loss, ${monthName(range.fromMonth)} to ${monthName(range.toMonth)}`}</h2>
      <DataState isLoading={query.isLoading} error={query.error ? toErrorState(query.error, () => void query.refetch()) : null} isEmpty={false} empty={{ title: '' }}>
        {r ? <Report r={r} /> : null}
      </DataState>
    </>
  );
}

type Month = CompanyReportDto['months'][number];
type Employee = CompanyReportDto['employees'][number];

function Report({ r }: { r: CompanyReportDto }) {
  const t = r.totals;
  const money = <T,>(key: string, header: string, of: (row: T) => number): Column<T> => ({ key, header, numeric: true, render: (row) => formatMoney(of(row)) });
  const costColumns = <T extends { costs: Month['costs'] }>() =>
    COST_KINDS.map((k) => money<T>(k, COST_LABELS[k], (row) => row.costs[k]));
  const notes = [
    t.pendingSalesPaise ? `${formatMoney(t.pendingSalesPaise)} of sales has no purchase cost yet, so it is not in the profit. Net profit will rise as those purchases are entered.` : null,
    r.draftSalaryPaise ? `${formatMoney(r.draftSalaryPaise)} of salary is still in draft and not counted.` : null,
    r.committedPaise ? `${formatMoney(r.committedPaise)} of gifts and services is approved but not yet given; not counted.` : null,
    r.unknownSampleUnits ? `${r.unknownSampleUnits} sample units are of products never purchased, so their cost is unknown.` : null,
  ].filter((n): n is string => n !== null);

  return (
    <>
      <div className="mb-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Sales" value={formatMoney(t.salesPaise)} />
        <StatTile label="Product profit" value={formatMoney(t.grossPaise)} />
        <StatTile label="Total expenses" value={formatMoney(t.expensesPaise)} />
        <StatTile label="Net profit" value={formatMoney(t.netPaise)} tone={t.netPaise < 0 ? 'danger' : 'success'} />
      </div>
      {notes.length ? (
        <ul className="mb-4 space-y-1 text-sm text-warning-fg">
          {notes.map((n) => <li key={n}>{n}</li>)}
        </ul>
      ) : null}
      <CompanyCharts report={r} />
      <p data-print-hide className="mb-4 flex flex-wrap gap-x-4 gap-y-1 text-sm text-text-muted">
        <span>See the records:</span>
        {COST_KINDS.map((k) => <Link key={k} href={SOURCE[k]} className="text-accent hover:underline">{COST_LABELS[k]}</Link>)}
      </p>
      <Card title="By month" flat>
        <DataTable
          rows={r.months}
          rowKey={(m) => m.month}
          columns={[
            { key: 'month', header: 'Month', render: (m) => monthName(m.month) },
            money<Month>('gross', 'Product profit', (m) => m.grossPaise),
            ...costColumns<Month>(),
            money<Month>('expenses', 'Total expenses', (m) => m.expensesPaise),
            money<Month>('net', 'Net profit', (m) => m.netPaise),
          ]}
        />
      </Card>
      <div className="mt-4" data-print-hide>
        <Card title="By employee" flat>
          <DataState isLoading={false} error={null} isEmpty={r.employees.length === 0} empty={{ title: 'Nothing in these months' }}>
            <DataTable
              rows={r.employees}
              rowKey={(e) => e.id ?? 'company'}
              columns={[
                { key: 'name', header: 'Employee', render: (e) => <span className="font-medium">{e.name}</span> },
                ...costColumns<Employee>(),
                money<Employee>('total', 'Total cost', (e) => e.expensesPaise),
                money<Employee>('gross', 'Product profit', (e) => e.grossPaise),
              ]}
            />
          </DataState>
        </Card>
      </div>
    </>
  );
}
