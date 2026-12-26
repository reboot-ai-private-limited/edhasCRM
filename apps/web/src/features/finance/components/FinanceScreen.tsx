'use client';

import { COST_KINDS, COST_LABELS, type CompanyReportDto, type CostKind, type FinanceReportDto, type ProfitFigures } from '@edhas/contracts';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DataState } from '@/components/ui/DataState';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Input } from '@/components/ui/Input';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatTile } from '@/components/ui/StatTile';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { companyApi, financeApi } from '@/lib/api/endpoints/finance';
import { toErrorState } from '@/lib/api/toErrorState';
import { istDate } from '@/lib/dates';
import { financialYearOf } from '@/lib/financial-year';
import { formatDate, formatMoney } from '@/lib/format';
import { authedQueryOptions } from '@/lib/query/factory';
import { keys, staleTime } from '@/lib/query/keys';
import { useFinancialYear } from '@/lib/useFinancialYear';
import { doctorSpend, downloadSheets, financeSheets, marginPercent, PENDING_REASON, statement, totalCost } from '../lib/finance';
import { CompanyCharts, monthName } from './CompanyCharts';

/** The screen each cost is recorded on. */
const SOURCE: Record<CostKind, string> = { SALARY: '/payroll', TADA: '/expenses', GIFT: '/doctor-gifts', SERVICE: '/doctor-services', SAMPLE: '/sample-requests', OTHER: '/company-expenses' };

const money = (key: string, header: string, value: (r: ProfitFigures) => number): Column<ProfitFigures> => ({ key, header, numeric: true, render: (r) => formatMoney(value(r)) });
const FIGURE_COLUMNS: Column<ProfitFigures>[] = [
  money('sales', 'Sales', (r) => r.salesPaise),
  money('cost', 'Cost', (r) => r.costPaise),
  money('profit', 'Profit', (r) => r.profitPaise),
  { key: 'margin', header: 'Margin', numeric: true, render: (r) => (marginPercent(r) === null ? '—' : `${marginPercent(r)}%`) },
  money('pending', 'Cost pending', (r) => r.pendingSalesPaise),
];

function Table<T extends ProfitFigures>({ rows, lead, rowKey }: { rows: T[]; lead: Column<T>[]; rowKey: (r: T) => string }) {
  return (
    <Card flat>
      <DataState isLoading={false} error={null} isEmpty={rows.length === 0} empty={{ title: 'No sales in these dates' }}>
        <DataTable columns={[...lead, ...(FIGURE_COLUMNS as unknown as Column<T>[])]} rows={rows} rowKey={rowKey} />
      </DataState>
    </Card>
  );
}

const named = <T extends { name: string }>(header: string): Column<T>[] => [{ key: 'name', header, render: (r) => <span className="font-medium">{r.name}</span> }];

const lastDay = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).toISOString().slice(0, 10);

/** One profit-and-loss page (Admin only): sales against everything the company spent, and who and what it came from. */
export function FinanceScreen() {
  const { year } = useFinancialYear();
  const fy = year ?? financialYearOf(istDate());
  // The financial year in view (April to March), narrowed by the two months.
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const range = { fromMonth: from || `${fy}-04`, toMonth: to || `${fy + 1}-03` };
  const dates = { from: `${range.fromMonth}-01`, to: lastDay(range.toMonth) };
  const company = useQuery(authedQueryOptions({ queryKey: keys.purchases.company(range), fetch: (token, signal) => companyApi.report(token, range, signal), staleTime: staleTime.live }));
  const sales = useQuery(authedQueryOptions({ queryKey: keys.purchases.report(dates), fetch: (token, signal) => financeApi.report(token, dates, signal), staleTime: staleTime.live }));
  const error = company.error ?? sales.error;
  const r = company.data;
  const s = sales.data;

  return (
    <>
      <div data-print-hide>
        <PageHeader title="Finance: profit and loss" />
        <div className="my-4 flex flex-wrap items-center gap-3">
          <Input type="month" aria-label="From month" value={range.fromMonth} onChange={(e) => setFrom(e.target.value)} className="w-44" />
          <Input type="month" aria-label="To month" value={range.toMonth} onChange={(e) => setTo(e.target.value)} className="w-44" />
          <div className="ml-auto flex gap-2">
            <Button variant="secondary" disabled={!r || !s} onClick={() => r && s && void downloadSheets(financeSheets(r, s), `profit-loss-${range.fromMonth}-to-${range.toMonth}.xlsx`)}>Download Excel</Button>
            <Button variant="secondary" disabled={!r} onClick={() => window.print()}>Print or save as PDF</Button>
          </div>
        </div>
      </div>
      <h2 className="mb-3 hidden text-lg font-semibold print:block">{`Profit and loss, ${monthName(range.fromMonth)} to ${monthName(range.toMonth)}`}</h2>
      <DataState isLoading={company.isLoading || sales.isLoading} error={error ? toErrorState(error, () => void Promise.all([company.refetch(), sales.refetch()])) : null} isEmpty={false} empty={{ title: '' }}>
        {r && s ? <Report r={r} s={s} /> : null}
      </DataState>
    </>
  );
}

type Month = CompanyReportDto['months'][number];
type Person = CompanyReportDto['employees'][number];
type Doctor = CompanyReportDto['doctors'][number];

const amount = <T,>(key: string, header: string, of: (row: T) => number): Column<T> => ({ key, header, numeric: true, render: (row) => formatMoney(of(row)) });

function Report({ r, s }: { r: CompanyReportDto; s: FinanceReportDto }) {
  const t = r.totals;
  const notes = [
    t.pendingSalesPaise ? `${formatMoney(t.pendingSalesPaise)} of sales has no purchase cost yet, so it is not in the profit.` : null,
    r.draftSalaryPaise ? `${formatMoney(r.draftSalaryPaise)} of salary is still in draft and not counted.` : null,
    r.committedPaise ? `${formatMoney(r.committedPaise)} of gifts and services is approved but not yet given; not counted.` : null,
    r.unknownSampleUnits ? `${r.unknownSampleUnits} sample units are of products never purchased, so their cost is unknown.` : null,
  ].filter((n): n is string => n !== null);

  return (
    <>
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <StatTile label="Sales" value={formatMoney(t.salesPaise)} />
        <StatTile label="Total company cost" value={formatMoney(totalCost(r))} note="Goods sold and expenses" />
        <StatTile label={t.netPaise < 0 ? 'Loss' : 'Profit'} value={formatMoney(Math.abs(t.netPaise))} tone={t.netPaise < 0 ? 'danger' : 'success'} />
      </div>
      {notes.length ? (
        <ul className="mb-4 space-y-1 text-sm text-warning-fg">
          {notes.map((n) => <li key={n}>{n}</li>)}
        </ul>
      ) : null}

      <div className="mb-4 max-w-2xl">
        <Card title="Statement">
          <ul className="divide-y divide-border text-sm">
            {statement(r).map((l) => (
              <li key={l.label} className={`flex justify-between gap-4 px-5 py-1.5 ${l.total ? 'font-semibold' : ''} ${l.part ? 'pl-10 text-text-subtle' : ''}`}>
                <span>{l.label}</span>
                <span className="tabular-nums">{formatMoney(l.paise)}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <CompanyCharts report={r} />
      <p data-print-hide className="mb-4 flex flex-wrap gap-x-4 gap-y-1 text-sm text-text-muted">
        <span>See the records:</span>
        {COST_KINDS.map((k) => <Link key={k} href={SOURCE[k]} className="text-accent hover:underline">{COST_LABELS[k]}</Link>)}
      </p>

      <div data-print-hide>
        <Tabs defaultValue="people">
          <TabsList>
            {[['people', 'People'], ['distributors', 'Distributors'], ['doctors', 'Doctors'], ['months', 'Months'], ['products', 'Products'], ['invoices', 'Invoices'], ['suppliers', 'Suppliers'], ['pending', 'Cost pending']].map(([value, label]) => (
              <TabsTrigger key={value} value={value!}>{label}</TabsTrigger>
            ))}
          </TabsList>
          <div className="mt-4">
            <TabsContent value="people">
              <Card flat>
                <DataState isLoading={false} error={null} isEmpty={r.employees.length === 0} empty={{ title: 'Nothing in these months' }}>
                  <DataTable
                    rows={r.employees}
                    rowKey={(e) => e.id ?? 'company'}
                    columns={[
                      { key: 'name', header: 'Name', render: (e) => <span className="font-medium">{e.name}</span> },
                      amount<Person>('salary', 'Salary', (e) => e.costs.SALARY),
                      amount<Person>('ta', 'TA', (e) => e.taPaise),
                      amount<Person>('da', 'DA', (e) => e.daPaise),
                      amount<Person>('claims', 'Claims', (e) => e.claimsPaise),
                      amount<Person>('gifts', 'Gifts', (e) => e.costs.GIFT),
                      amount<Person>('services', 'Services', (e) => e.costs.SERVICE),
                      amount<Person>('samples', 'Samples', (e) => e.costs.SAMPLE),
                      amount<Person>('total', 'Total cost', (e) => e.expensesPaise),
                      amount<Person>('sales', 'Sales', (e) => e.salesPaise),
                      amount<Person>('pending', 'No cost yet', (e) => e.pendingSalesPaise),
                      amount<Person>('gross', 'Product profit', (e) => e.grossPaise),
                      amount<Person>('net', 'Profit or loss', (e) => e.netPaise),
                    ]}
                  />
                </DataState>
              </Card>
            </TabsContent>
            <TabsContent value="distributors"><Table rows={s.distributors} rowKey={(x) => x.id} lead={named('Distributor')} /></TabsContent>
            <TabsContent value="doctors">
              <p className="mb-2 text-sm text-text-muted">What was spent on each doctor against the sales reported for them. These goods are already in distributor sales, so this is not part of the profit above.</p>
              <Card flat>
                <DataState isLoading={false} error={null} isEmpty={r.doctors.length === 0} empty={{ title: 'Nothing for doctors in these months' }}>
                  <DataTable
                    rows={r.doctors}
                    rowKey={(d) => d.id}
                    columns={[
                      { key: 'name', header: 'Doctor', render: (d) => <span className="font-medium">{d.name}</span> },
                      amount<Doctor>('sales', 'Sales reported', (d) => d.salesPaise),
                      amount<Doctor>('gifts', 'Gifts', (d) => d.giftsPaise),
                      amount<Doctor>('services', 'Services', (d) => d.servicesPaise),
                      amount<Doctor>('samples', 'Samples', (d) => d.samplesPaise),
                      amount<Doctor>('spent', 'Spent', doctorSpend),
                      amount<Doctor>('left', 'Sales less spent', (d) => d.salesPaise - doctorSpend(d)),
                    ]}
                  />
                </DataState>
              </Card>
            </TabsContent>
            <TabsContent value="months">
              <Card flat>
                <DataTable
                  rows={r.months}
                  rowKey={(m) => m.month}
                  columns={[
                    { key: 'month', header: 'Month', render: (m) => monthName(m.month) },
                    amount<Month>('sales', 'Sales', (m) => m.salesPaise),
                    amount<Month>('gross', 'Product profit', (m) => m.grossPaise),
                    ...COST_KINDS.map((k) => amount<Month>(k, COST_LABELS[k], (m) => m.costs[k])),
                    amount<Month>('net', 'Profit or loss', (m) => m.netPaise),
                  ]}
                />
              </Card>
            </TabsContent>
            <TabsContent value="products"><Table rows={s.products} rowKey={(x) => x.id} lead={named('Product')} /></TabsContent>
                <TabsContent value="invoices">
                  <Table
                    rows={s.invoices}
                    rowKey={(x) => x.id}
                    lead={[
                      { key: 'number', header: 'Invoice no.', render: (x) => <Link href={`/invoices/${x.id}`} className="text-accent hover:underline">{x.name}</Link> },
                      { key: 'date', header: 'Date', render: (x) => formatDate(x.date) },
                      { key: 'distributor', header: 'Distributor', render: (x) => x.distributorName },
                    ]}
                  />
                </TabsContent>
                <TabsContent value="suppliers">
                  <Table rows={s.suppliers} rowKey={(x) => x.id} lead={[...named<FinanceReportDto['suppliers'][number]>('Supplier'), { key: 'bought', header: 'Bought', numeric: true, render: (x) => formatMoney(x.boughtPaise) }]} />
                </TabsContent>
                <TabsContent value="pending">
                  <Card flat>
                    <DataState isLoading={false} error={null} isEmpty={s.pending.length === 0} empty={{ title: 'Every sold line has a cost' }}>
                      <DataTable
                        rows={s.pending}
                        rowKey={(x) => `${x.orderId}-${x.productName}-${x.batchNo}-${x.units}-${x.salesPaise}`}
                        columns={[
                          { key: 'number', header: 'Invoice no.', render: (x) => <Link href={`/invoices/${x.orderId}`} className="text-accent hover:underline">{x.invoiceNumber ?? '(no number)'}</Link> },
                          { key: 'date', header: 'Date', render: (x) => formatDate(x.date) },
                          { key: 'product', header: 'Product', render: (x) => x.productName },
                          { key: 'batch', header: 'Batch', render: (x) => x.batchNo ?? '—' },
                          { key: 'units', header: 'Units', numeric: true, render: (x) => x.units },
                          { key: 'sales', header: 'Sales', numeric: true, render: (x) => formatMoney(x.salesPaise) },
                          { key: 'reason', header: 'Reason', render: (x) => PENDING_REASON[x.status] },
                        ]}
                      />
                    </DataState>
                  </Card>
                </TabsContent>
          </div>
        </Tabs>
      </div>
    </>
  );
}
