'use client';

import type { FinanceReportDto, ProfitFigures } from '@edhas/contracts';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DataState } from '@/components/ui/DataState';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Input } from '@/components/ui/Input';
import { StatTile } from '@/components/ui/StatTile';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { financeApi } from '@/lib/api/endpoints/finance';
import { toErrorState } from '@/lib/api/toErrorState';
import { istDate } from '@/lib/dates';
import { financialYearOf } from '@/lib/financial-year';
import { formatDate, formatMoney } from '@/lib/format';
import { authedQueryOptions } from '@/lib/query/factory';
import { keys, staleTime } from '@/lib/query/keys';
import { useFinancialYear } from '@/lib/useFinancialYear';
import { CompanyView } from './CompanyView';
import { PageHeader } from '@/components/ui/PageHeader';
import { coveragePercent, marginPercent, downloadSheets, PENDING_REASON, reportSheets } from '../lib/finance';

/** The company's net profit, and the product sales behind it. */
export function FinanceScreen() {
  return (
    <>
      <div data-print-hide>
        <PageHeader title="Finance" />
      </div>
      <Tabs defaultValue="company">
        <div data-print-hide>
          <TabsList>
            <TabsTrigger value="company">Company</TabsTrigger>
            <TabsTrigger value="products">Product sales</TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="company"><CompanyView /></TabsContent>
        <TabsContent value="products"><ProductSales /></TabsContent>
      </Tabs>
    </>
  );
}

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
const monthName = (m: string) => new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', month: 'short', year: 'numeric' }).format(new Date(`${m}-01T00:00:00Z`));

/** Profit and loss on product sales: sales without GST, less what each sold batch cost. */
export function ProductSales() {
  const { year } = useFinancialYear();
  const fy = year ?? financialYearOf(istDate());
  // The financial year in view (April to March), narrowed by the two dates.
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const range = { from: from || `${fy}-04-01`, to: to || `${fy + 1}-03-31` };
  const query = useQuery(authedQueryOptions({ queryKey: keys.purchases.report(range), fetch: (token, signal) => financeApi.report(token, range, signal), staleTime: staleTime.live }));
  const r = query.data;

  const download = (report: FinanceReportDto) => void downloadSheets(reportSheets(report), `profit-loss-${range.from}-to-${range.to}.xlsx`);

  return (
    <>
      <div className="my-4 flex flex-wrap items-center gap-3">
        <Input type="date" aria-label="From" value={range.from} onChange={(e) => setFrom(e.target.value)} className="w-44" />
        <Input type="date" aria-label="To" value={range.to} onChange={(e) => setTo(e.target.value)} className="w-44" />
        <Button variant="secondary" className="ml-auto" disabled={!r} onClick={() => r && download(r)}>Download Excel</Button>
      </div>
      <DataState isLoading={query.isLoading} error={query.error ? toErrorState(query.error, () => void query.refetch()) : null} isEmpty={false} empty={{ title: '' }}>
        {r ? (
          <>
            <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatTile label="Sales" value={formatMoney(r.totals.salesPaise)} note={coveragePercent(r.totals) === null ? undefined : `Cost known for ${coveragePercent(r.totals)}%`} />
              <StatTile label="Cost of what was sold" value={formatMoney(r.totals.costPaise)} />
              <StatTile label="Gross profit" value={formatMoney(r.totals.profitPaise)} note={marginPercent(r.totals) === null ? undefined : `Margin ${marginPercent(r.totals)}%`} tone={r.totals.profitPaise < 0 ? 'danger' : 'success'} />
              <StatTile label="Cost pending" value={formatMoney(r.totals.pendingSalesPaise)} note={`${r.pending.length} lines`} tone={r.pending.length ? 'warning' : undefined} />
            </div>
            <Tabs defaultValue="months">
              <TabsList>
                {[['months', 'Months'], ['products', 'Product'], ['distributors', 'Distributor'], ['invoices', 'Invoice'], ['suppliers', 'Supplier'], ['employees', 'Employee'], ['pending', 'Cost pending']].map(([value, label]) => (
                  <TabsTrigger key={value} value={value!}>{label}</TabsTrigger>
                ))}
              </TabsList>
              <div className="mt-4">
                <TabsContent value="months">
                  <MonthBars rows={r.months} />
                  <Table rows={r.months} rowKey={(x) => x.id} lead={[{ key: 'month', header: 'Month', render: (x) => monthName(x.id) }]} />
                </TabsContent>
                <TabsContent value="products"><Table rows={r.products} rowKey={(x) => x.id} lead={named('Product')} /></TabsContent>
                <TabsContent value="distributors"><Table rows={r.distributors} rowKey={(x) => x.id} lead={named('Distributor')} /></TabsContent>
                <TabsContent value="invoices">
                  <Table
                    rows={r.invoices}
                    rowKey={(x) => x.id}
                    lead={[
                      { key: 'number', header: 'Invoice no.', render: (x) => <Link href={`/invoices/${x.id}`} className="text-accent hover:underline">{x.name}</Link> },
                      { key: 'date', header: 'Date', render: (x) => formatDate(x.date) },
                      { key: 'distributor', header: 'Distributor', render: (x) => x.distributorName },
                    ]}
                  />
                </TabsContent>
                <TabsContent value="suppliers">
                  <Table rows={r.suppliers} rowKey={(x) => x.id} lead={[...named<FinanceReportDto['suppliers'][number]>('Supplier'), { key: 'bought', header: 'Bought', numeric: true, render: (x) => formatMoney(x.boughtPaise) }]} />
                </TabsContent>
                <TabsContent value="employees"><Table rows={r.employees} rowKey={(x) => x.id} lead={named('Employee')} /></TabsContent>
                <TabsContent value="pending">
                  <Card flat>
                    <DataState isLoading={false} error={null} isEmpty={r.pending.length === 0} empty={{ title: 'Every sold line has a cost' }}>
                      <DataTable
                        rows={r.pending}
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
          </>
        ) : null}
      </DataState>
    </>
  );
}

/** Sales and profit side by side for each month; the figures are in the table below. */
function MonthBars({ rows }: { rows: FinanceReportDto['months'] }) {
  const top = Math.max(1, ...rows.map((r) => r.salesPaise));
  if (rows.length === 0) return null;
  const bar = (value: number, tone: string, title: string) => <div title={title} className={`w-4 rounded-t ${tone}`} style={{ height: `${(Math.max(0, value) / top) * 100}%` }} />;
  return (
    <figure aria-label="Sales and profit by month" className="mb-4 rounded-lg border border-border bg-surface p-5">
      <div className="flex h-40 items-end gap-6 overflow-x-auto">
        {rows.map((r) => (
          <div key={r.id} className="flex h-full flex-col items-center justify-end gap-1">
            <div className="flex min-h-0 flex-1 items-end gap-1">
              {bar(r.salesPaise, 'bg-accent', `Sales ${formatMoney(r.salesPaise)}`)}
              {bar(r.profitPaise, 'bg-success', `Profit ${formatMoney(r.profitPaise)}`)}
            </div>
            <span className="text-xs text-text-subtle">{monthName(r.id)}</span>
          </div>
        ))}
      </div>
      <figcaption className="mt-3 flex gap-4 text-xs text-text-muted">
        <span className="flex items-center gap-1"><span className="size-2 rounded-sm bg-accent" /> Sales</span>
        <span className="flex items-center gap-1"><span className="size-2 rounded-sm bg-success" /> Profit</span>
      </figcaption>
    </figure>
  );
}
