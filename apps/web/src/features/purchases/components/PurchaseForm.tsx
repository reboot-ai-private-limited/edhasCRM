'use client';

import type { PurchaseDto } from '@edhas/contracts';
import { Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { FormField } from '@/components/ui/FormField';
import { Input, Textarea } from '@/components/ui/Input';
import { MonthPicker } from '@/components/ui/MonthPicker';
import { PageHeader } from '@/components/ui/PageHeader';
import { SearchableSelect } from '@/components/ui/SearchableSelect';
import { Skeleton } from '@/components/ui/Skeleton';
import { istDate } from '@/lib/dates';
import { formatMoney } from '@/lib/format';
import { focusFirstInvalid, serverFieldErrors } from '@/lib/formErrors';
import { useAllProducts, usePurchase, usePurchaseDefaults, useSavePurchase, useSuppliers } from '../hooks/usePurchases';
import { draftOf, emptyLine, newDraft, toInput, totalsOf, type LineDraft, type PurchaseDraft } from '../lib/draft';
import { SupplierDialog } from './SupplierDialog';
import { TotalsBlock } from './TotalsBlock';

/** A new purchase invoice, or one being changed (`id`). */
export function PurchaseFormScreen({ id }: { id?: string }) {
  return id ? <Existing id={id} /> : <New />;
}

function New() {
  const defaults = usePurchaseDefaults();
  if (!defaults.data) return <Skeleton className="h-96 w-full" />;
  return <PurchaseForm initial={newDraft(defaults.data, istDate())} gstPercent={defaults.data.gstPercent} current={null} />;
}

function Existing({ id }: { id: string }) {
  const purchase = usePurchase(id);
  const defaults = usePurchaseDefaults();
  if (!purchase.data || !defaults.data) return <Skeleton className="h-96 w-full" />;
  return <PurchaseForm initial={draftOf(purchase.data)} gstPercent={defaults.data.gstPercent} current={purchase.data} />;
}

type HeaderKey = Exclude<keyof PurchaseDraft, 'lines' | 'supplierId'>;
const REQUIRED = new Set<HeaderKey>(['invoiceNumber', 'invoiceDate', 'buyerName']);
const LINE_REQUIRED = new Set<keyof LineDraft>(['batchNo', 'expiryDate', 'quantity', 'rate', 'gst']);
/** The server's field names as this form has them. */
const formKeys = (errors: Record<string, string>) =>
  Object.fromEntries(Object.entries(errors).map(([k, v]) => [k.replace('buyer.name', 'buyerName').replace('ratePaise', 'rate').replace('gstPercent', 'gst').replace('mrpPaise', 'mrp'), v]));
const HEADER: Array<[HeaderKey, string, string?]> = [
  ['invoiceNumber', 'Invoice no.'],
  ['invoiceDate', 'Dated', 'date'],
  ['eWayBillNo', 'e-Way bill no.'],
  ['deliveryNote', 'Delivery note'],
  ['deliveryNoteDate', 'Delivery note date', 'date'],
  ['dispatchDocNo', 'Dispatch doc no.'],
  ['dispatchedThrough', 'Dispatched through'],
  ['destination', 'Destination'],
];

function PurchaseForm({ initial, gstPercent, current }: { initial: PurchaseDraft; gstPercent: number; current: PurchaseDto | null }) {
  const router = useRouter();
  const suppliers = useSuppliers();
  const products = useAllProducts();
  const [draft, setDraft] = useState(initial);
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const clear = (field: string) => setErrors(({ [field]: _, ...rest }) => rest);
  const refuse = (found: Record<string, string>) => {
    setErrors(found);
    focusFirstInvalid();
  };
  const [adding, setAdding] = useState(false);
  const save = useSavePurchase((saved) => router.push(`/purchases/${saved.id}`));

  const supplier = suppliers.data?.find((s) => s.id === draft.supplierId);
  const totals = totalsOf(draft, supplier);
  const set = (key: HeaderKey, value: string) => {
    clear(key);
    setDraft((d) => ({ ...d, [key]: value }));
  };
  const setLine = (key: number, change: Partial<LineDraft>) => {
    const i = draft.lines.findIndex((l) => l.key === key);
    for (const field of Object.keys(change)) clear(`lines.${i}.${field}`);
    setDraft((d) => ({ ...d, lines: d.lines.map((l) => (l.key === key ? { ...l, ...change } : l)) }));
  };
  const productOptions = (products.data?.items ?? []).map((p) => ({ value: p.id, label: `${p.name} (${p.sku})` }));
  const pickProduct = (key: number, productId: string) => {
    const p = products.data?.items.find((x) => x.id === productId);
    setLine(key, { productId, hsn: p?.hsn ?? '', mrp: p?.mrpPaise ? (p.mrpPaise / 100).toFixed(2) : '' });
  };
  const submit = () => {
    const result = toInput(draft);
    if ('errors' in result) return refuse(result.errors);
    setErrors({});
    save.mutate({ id: current?.id ?? null, body: result.body, file }, { onError: (e) => refuse(formKeys(serverFieldErrors(e))) });
  };

  const input = (key: HeaderKey, label: string, type = 'text') => (
    <FormField key={key} label={label} htmlFor={`p-${key}`} required={REQUIRED.has(key)} error={errors[key]}>
      <Input id={`p-${key}`} type={type} value={draft[key]} aria-invalid={Boolean(errors[key])} onChange={(e) => set(key, e.target.value)} />
    </FormField>
  );
  const cell = (i: number, line: LineDraft, key: keyof Omit<LineDraft, 'key' | 'productId'>, label: string, type = 'text', width = 'w-24') => {
    const error = errors[`lines.${i}.${key}`];
    return (
      <label className={`block ${width}`}>
        <span className="mb-1 block text-xs text-text-subtle">
          {label}
          {LINE_REQUIRED.has(key) ? <span aria-hidden className="text-danger-fg"> *</span> : null}
        </span>
        <Input type={type} aria-label={label} aria-invalid={Boolean(error)} value={line[key]} onChange={(e) => setLine(line.key, { [key]: e.target.value })} />
        {error ? <span role="alert" className="mt-1 block text-xs text-danger-fg">{error}</span> : null}
      </label>
    );
  };
  // Two lists rather than the browser's month input, which is a plain text box in Firefox and Safari.
  const mfgCell = (i: number, line: LineDraft) => {
    const error = errors[`lines.${i}.mfgMonth`];
    const thisYear = Number(istDate().slice(0, 4));
    const savedYear = Number(line.mfgMonth.slice(0, 4)) || thisYear;
    return (
      <div role="group" aria-label="Mfg month" className="w-64">
        <span className="mb-1 flex justify-between text-xs text-text-subtle">
          Mfg month
          {line.mfgMonth ? (
            <button type="button" onClick={() => setLine(line.key, { mfgMonth: '' })} className="text-accent hover:underline">Clear</button>
          ) : null}
        </span>
        <MonthPicker value={line.mfgMonth} onChange={(mfgMonth) => setLine(line.key, { mfgMonth })} fromYear={Math.min(1999, savedYear)} toYear={Math.max(thisYear, savedYear)} aria-invalid={Boolean(error)} />
        {error ? <span role="alert" className="mt-1 block text-xs text-danger-fg">{error}</span> : null}
      </div>
    );
  };

  return (
    <>
      <PageHeader title={current ? `Edit purchase ${current.invoiceNumber}` : 'Add purchase invoice'} />
      <div className="space-y-4">
        <Card title="Supplier and invoice">
          <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <FormField label="Supplier" htmlFor="p-supplier" required error={errors.supplierId}>
                <SearchableSelect
                  id="p-supplier"
                  aria-invalid={Boolean(errors.supplierId)}
                  value={draft.supplierId}
                  onValueChange={(supplierId) => {
                    clear('supplierId');
                    setDraft((d) => ({ ...d, supplierId }));
                  }}
                  options={(suppliers.data ?? []).filter((s) => s.status === 'active' || s.id === draft.supplierId).map((s) => ({ value: s.id, label: s.gstin ? `${s.name} — ${s.gstin}` : s.name }))}
                  placeholder="Choose the company you bought from"
                />
              </FormField>
              <button type="button" onClick={() => setAdding(true)} className="mt-1 text-sm text-accent hover:underline">+ New supplier</button>
              {supplier ? <p className="mt-1 text-sm text-text-subtle">{[supplier.address, supplier.stateName].filter(Boolean).join(' · ')}</p> : null}
            </div>
            {HEADER.map(([key, label, type]) => input(key, label, type))}
          </div>
        </Card>
        <Card title="Buyer (Bill to)">
          <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
            {input('buyerName', 'Name')}
            {input('buyerGstin', 'GSTIN')}
            {input('buyerState', 'State')}
            {input('placeOfSupply', 'Place of supply')}
            <div className="sm:col-span-2 lg:col-span-4">
              <FormField label="Address" htmlFor="p-buyerAddress" required={false}>
                <Textarea id="p-buyerAddress" value={draft.buyerAddress} onChange={(e) => set('buyerAddress', e.target.value)} />
              </FormField>
            </div>
          </div>
        </Card>
        <Card title="Products">
          <ul className="divide-y divide-border">
            {draft.lines.map((line, i) => (
              <li key={line.key} className="space-y-3 p-5">
                <div className="flex items-end gap-3">
                  <div className="min-w-0 flex-1">
                    <FormField label={`Product ${i + 1}`} htmlFor={`p-product-${line.key}`} required error={errors[`lines.${i}.productId`]}>
                      <SearchableSelect id={`p-product-${line.key}`} aria-invalid={Boolean(errors[`lines.${i}.productId`])} value={line.productId} onValueChange={(v) => pickProduct(line.key, v)} options={productOptions} placeholder="Choose a product" />
                    </FormField>
                  </div>
                  <span className="pb-2 text-sm font-medium tabular-nums">{formatMoney(totals.lineAmountsPaise[i] ?? 0)}</span>
                  <Button size="sm" variant="secondary" aria-label={`Remove product ${i + 1}`} disabled={draft.lines.length === 1} onClick={() => {
                    // Errors are by position, which removing a line shifts.
                    setErrors({});
                    setDraft((d) => ({ ...d, lines: d.lines.filter((l) => l.key !== line.key) }));
                  }}>
                    <Trash2 aria-hidden className="size-4" />
                  </Button>
                </div>
                <div className="flex flex-wrap gap-3">
                  {cell(i, line, 'batchNo', 'Batch no.', 'text', 'w-36')}
                  {mfgCell(i, line)}
                  {cell(i, line, 'expiryDate', 'Expiry', 'date', 'w-40')}
                  {cell(i, line, 'hsn', 'HSN/SAC', 'text', 'w-28')}
                  {cell(i, line, 'packages', 'Packages')}
                  {cell(i, line, 'mrp', 'MRP ₹')}
                  {cell(i, line, 'quantity', 'Quantity')}
                  {cell(i, line, 'freeQty', 'Free qty')}
                  {cell(i, line, 'rate', 'Rate ₹')}
                  {cell(i, line, 'gst', 'GST %', 'text', 'w-20')}
                </div>
              </li>
            ))}
          </ul>
          <div className="border-t border-border p-5">
            <Button variant="secondary" onClick={() => setDraft((d) => ({ ...d, lines: [...d.lines, emptyLine(gstPercent)] }))}>Add product</Button>
          </div>
        </Card>
        <Card title="Totals">
          <div className="grid gap-6 p-5 lg:grid-cols-2">
            <div className="space-y-4">
              {input('freight', 'Freight and other charges ₹')}
              {input('roundOff', 'Round-off ₹ (empty: automatic)')}
              <FormField label="Supplier's invoice (PDF, JPG or PNG, up to 5 MB)" htmlFor="p-file" required={false} {...(current?.attachment ? { hint: `Attached: ${current.attachment.name}. Choosing a file replaces it.` } : {})}>
                <input id="p-file" type="file" accept="application/pdf,image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-sm" />
              </FormField>
            </div>
            <TotalsBlock totals={totals} />
          </div>
        </Card>
        {Object.keys(errors).length > 0 ? <p role="alert" className="text-sm text-danger-fg">Check the highlighted fields.</p> : null}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => router.back()}>Cancel</Button>
          <Button disabled={save.isPending} onClick={submit}>{save.isPending ? 'Saving…' : 'Save'}</Button>
        </div>
      </div>
      {adding ? <SupplierDialog supplier={null} onClose={() => setAdding(false)} onSaved={(s) => setDraft((d) => ({ ...d, supplierId: s.id }))} /> : null}
    </>
  );
}
