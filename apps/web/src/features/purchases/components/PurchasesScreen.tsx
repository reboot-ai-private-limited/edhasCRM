'use client';

import type { PurchaseRowDto, SupplierDto } from '@edhas/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DataState } from '@/components/ui/DataState';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { SearchInput } from '@/components/ui/ListToolbar';
import { Select } from '@/components/ui/Select';
import { PageHeader } from '@/components/ui/PageHeader';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { toErrorState } from '@/lib/api/toErrorState';
import { downloadCsv } from '@/lib/csv';
import { formatDate, formatMoney } from '@/lib/format';
import { downloadXlsx } from '@/lib/xlsx';
import { matchesSearch } from '@/lib/search';
import { useIsReadOnly } from '@/lib/useFinancialYear';
import { usePurchases, useSuppliers } from '../hooks/usePurchases';
import { purchaseSum } from '../lib/draft';
import { inPeriod, MONTH_NAMES, PURCHASE_EXPORT_HEADER, purchasesCsv, purchasesFileStem, purchasesSheet } from '../lib/export';
import { SupplierDialog } from './SupplierDialog';

/** What Edhas buys: the suppliers' invoices of the financial year in view, and the supplier master. */
export function PurchasesScreen() {
  const readOnly = useIsReadOnly();
  const purchases = usePurchases({});
  const suppliers = useSuppliers();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<SupplierDto | 'new' | null>(null);
  const [year, setYear] = useState('all');
  const [month, setMonth] = useState('all');
  const all = purchases.data ?? [];
  const years = [...new Set(all.map((r) => r.invoiceDate.slice(0, 4)))].sort().reverse();
  const rows = inPeriod(all, year, month).filter((r) => matchesSearch(`${r.invoiceNumber} ${r.supplierName}`, search));
  const filtered = search !== '' || year !== 'all' || month !== 'all';
  const stem = purchasesFileStem(year, month);

  const sum = purchaseSum(rows);

  const columns: readonly Column<PurchaseRowDto>[] = [
    { key: 'number', header: 'Invoice no.', render: (r) => <span className="font-medium">{r.invoiceNumber}</span> },
    { key: 'date', header: 'Date', render: (r) => formatDate(r.invoiceDate) },
    { key: 'supplier', header: 'Supplier', render: (r) => r.supplierName },
    { key: 'units', header: 'Units', numeric: true, render: (r) => r.units.toLocaleString('en-IN') },
    { key: 'taxable', header: 'Taxable', numeric: true, render: (r) => formatMoney(r.taxablePaise) },
    { key: 'total', header: 'Total', numeric: true, render: (r) => formatMoney(r.totalPaise) },
    {
      key: 'open',
      header: '',
      className: 'text-right',
      render: (r) => (
        <span className="inline-flex flex-wrap justify-end gap-x-3 gap-y-1 text-sm">
          <Link href={`/purchases/${r.id}`} className="text-accent hover:underline">Open</Link>
          <Link href={`/purchases/${r.id}/print`} target="_blank" className="text-accent hover:underline" aria-label={`View PDF of ${r.invoiceNumber}`}>View PDF</Link>
          <Link href={`/purchases/${r.id}/print?print=1`} target="_blank" className="text-accent hover:underline" aria-label={`Print ${r.invoiceNumber}`}>Print</Link>
          <Link href={`/purchases/${r.id}/print?print=1`} target="_blank" className="text-accent hover:underline" title="Opens the print window: choose Save as PDF" aria-label={`Download PDF of ${r.invoiceNumber}`}>Download PDF</Link>
        </span>
      ),
    },
  ];
  const supplierColumns: readonly Column<SupplierDto>[] = [
    { key: 'name', header: 'Name', render: (r) => <span className="font-medium">{r.name}</span> },
    { key: 'gstin', header: 'GSTIN', render: (r) => r.gstin ?? '—' },
    { key: 'state', header: 'State', render: (r) => r.stateName ?? '—' },
    { key: 'phone', header: 'Contact', render: (r) => r.phone ?? '—' },
    { key: 'status', header: 'Status', render: (r) => <Badge tone={r.status === 'active' ? 'success' : 'neutral'}>{r.status === 'active' ? 'Active' : 'Inactive'}</Badge> },
    { key: 'edit', header: '', className: 'text-right', render: (r) => <Button size="sm" variant="secondary" disabled={readOnly} onClick={() => setEditing(r)}>Edit</Button> },
  ];

  return (
    <>
      <PageHeader
        title="Purchases"
        description="Invoices from the companies Edhas buys from, batch by batch."
        actions={readOnly ? null : <Link href="/purchases/new" className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90">Add purchase invoice</Link>}
      />
      <Tabs defaultValue="invoices">
        <TabsList>
          <TabsTrigger value="invoices">Invoices</TabsTrigger>
          <TabsTrigger value="suppliers">Suppliers</TabsTrigger>
        </TabsList>
        <TabsContent value="invoices">
          <div className="my-4 flex flex-wrap items-center gap-3">
            <SearchInput value={search} onChange={setSearch} label="Search purchases" placeholder="Search invoice no. or supplier" />
            <div className="w-36">
              <Select aria-label="Year" value={year} onValueChange={setYear} options={[{ value: 'all', label: 'All years' }, ...years.map((y) => ({ value: y, label: y }))]} />
            </div>
            <div className="w-40">
              <Select aria-label="Month" value={month} onValueChange={setMonth} options={[{ value: 'all', label: 'All months' }, ...MONTH_NAMES.map((m, i) => ({ value: String(i + 1), label: m }))]} />
            </div>
            {filtered ? (
              <Button variant="ghost" size="sm" onClick={() => { setSearch(''); setYear('all'); setMonth('all'); }}>Clear filters</Button>
            ) : null}
            <span className="ml-auto flex gap-2">
              <Button variant="secondary" disabled={rows.length === 0} onClick={() => downloadCsv(`${stem}.csv`, purchasesCsv(rows))}>Export CSV</Button>
              <Button variant="secondary" disabled={rows.length === 0} onClick={() => void downloadXlsx(stem, 'Purchases', PURCHASE_EXPORT_HEADER, purchasesSheet(rows))}>Export Excel</Button>
            </span>
          </div>
          {rows.length > 0 ? (
            <p className="mb-3 flex flex-wrap gap-x-6 gap-y-1 text-sm text-text-muted">
              <span><b className="text-text">{sum.invoices}</b> {sum.invoices === 1 ? 'invoice' : 'invoices'}</span>
              <span>Without GST <b className="text-text">{formatMoney(sum.taxablePaise)}</b></span>
              <span>GST <b className="text-text">{formatMoney(sum.gstPaise)}</b></span>
              <span>Total <b className="text-text">{formatMoney(sum.totalPaise)}</b></span>
            </p>
          ) : null}
          <Card flat>
            <DataState
              isLoading={purchases.isLoading}
              error={purchases.error ? toErrorState(purchases.error, () => void purchases.refetch()) : null}
              isEmpty={rows.length === 0}
              empty={{ title: filtered ? 'No purchases match your filters' : 'No purchase invoices yet' }}
            >
              <DataTable columns={columns} rows={rows} rowKey={(r) => r.id} />
            </DataState>
          </Card>
        </TabsContent>
        <TabsContent value="suppliers">
          <div className="my-4 flex justify-end">
            <Button disabled={readOnly} onClick={() => setEditing('new')}>Add supplier</Button>
          </div>
          <Card flat>
            <DataState
              isLoading={suppliers.isLoading}
              error={suppliers.error ? toErrorState(suppliers.error, () => void suppliers.refetch()) : null}
              isEmpty={(suppliers.data ?? []).length === 0}
              empty={{ title: 'No suppliers yet' }}
            >
              <DataTable columns={supplierColumns} rows={suppliers.data ?? []} rowKey={(r) => r.id} />
            </DataState>
          </Card>
        </TabsContent>
      </Tabs>
      {editing ? <SupplierDialog supplier={editing === 'new' ? null : editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}
