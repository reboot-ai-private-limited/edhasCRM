'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DataState } from '@/components/ui/DataState';
import { PageHeader } from '@/components/ui/PageHeader';
import { toErrorState } from '@/lib/api/toErrorState';
import { formatDate, formatDateTime, formatMoney } from '@/lib/format';
import { useIsReadOnly } from '@/lib/useFinancialYear';
import { useDeletePurchase, usePurchase } from '../hooks/usePurchases';
import { TotalsBlock } from './TotalsBlock';

/** One purchase invoice as the supplier printed it, read only; Edit and Delete from here. */
export function PurchaseViewScreen({ id }: { id: string }) {
  const router = useRouter();
  const readOnly = useIsReadOnly();
  const query = usePurchase(id);
  const [confirming, setConfirming] = useState(false);
  const remove = useDeletePurchase(() => router.push('/purchases'));
  const p = query.data;

  return (
    <DataState isLoading={query.isLoading} error={query.error ? toErrorState(query.error, () => void query.refetch()) : null} isEmpty={false} empty={{ title: '' }}>
      {p ? (
        <>
          <PageHeader
            title={`Purchase ${p.invoiceNumber}`}
            description={`${p.supplier.name} · ${formatDate(p.invoiceDate)} · added by ${p.createdByName} on ${formatDateTime(p.createdAt)}${p.updatedByName && p.updatedAt ? ` · changed by ${p.updatedByName} on ${formatDateTime(p.updatedAt)}` : ''}`}
            actions={
              <div className="flex items-center gap-3">
                {p.attachment ? <a href={p.attachment.url} target="_blank" rel="noreferrer" className="text-sm text-accent hover:underline">{p.attachment.name}</a> : null}
                <Link href={`/purchases/${p.id}/print`} className="text-sm text-accent hover:underline">PDF view</Link>
                {readOnly ? null : (
                  <>
                    <Link href={`/purchases/${p.id}/edit`} className="text-sm text-accent hover:underline">Edit</Link>
                    <Button size="sm" variant="secondary" onClick={() => setConfirming(true)}>Delete</Button>
                  </>
                )}
              </div>
            }
          />
          <div className="space-y-4">
            <div className="grid gap-4 lg:grid-cols-3">
              <Card title="Supplier">
                <Block lines={[p.supplier.name, p.supplier.address, p.supplier.gstin && `GSTIN: ${p.supplier.gstin}`, p.supplier.stateName && `State: ${p.supplier.stateName}${p.supplier.stateCode ? ` (${p.supplier.stateCode})` : ''}`, p.supplier.phone, p.supplier.email, p.supplier.bankName && `Bank: ${[p.supplier.bankName, p.supplier.bankAccount, p.supplier.bankIfsc].filter(Boolean).join(' · ')}`]} />
              </Card>
              <Card title="Buyer (Bill to)">
                <Block lines={[p.buyer.name, p.buyer.address, p.buyer.gstin && `GSTIN: ${p.buyer.gstin}`, p.buyer.stateName, p.placeOfSupply && `Place of supply: ${p.placeOfSupply}`]} />
              </Card>
              <Card title="Dispatch">
                <Block lines={[p.eWayBillNo && `e-Way bill: ${p.eWayBillNo}`, p.deliveryNote && `Delivery note: ${p.deliveryNote}`, p.deliveryNoteDate && `Delivery note date: ${formatDate(p.deliveryNoteDate)}`, p.dispatchDocNo && `Dispatch doc: ${p.dispatchDocNo}`, p.dispatchedThrough && `Through: ${p.dispatchedThrough}`, p.destination && `Destination: ${p.destination}`]} />
              </Card>
            </div>
            <Card title="Products">
              <div className="overflow-x-auto">
                <table className="w-full min-w-max text-sm">
                  <thead>
                    <tr className="border-b border-border text-text-muted">
                      {['Product', 'Batch', 'Mfg', 'Expiry', 'HSN/SAC', 'Pkgs', 'MRP', 'Qty', 'Free', 'Rate', 'GST', 'Amount'].map((h, i) => (
                        <th key={h} className={`px-3 py-2 font-medium ${i > 4 ? 'text-right' : 'text-left'}`}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {p.lines.map((l) => (
                      <tr key={`${l.productId}-${l.batchNo}-${l.amountPaise}`} className="border-b border-border last:border-0 tabular-nums">
                        <td className="px-3 py-2 font-medium">{l.productName}</td>
                        <td className="px-3 py-2">{l.batchNo}</td>
                        <td className="px-3 py-2">{l.mfgMonth ?? '—'}</td>
                        <td className="px-3 py-2">{formatDate(l.expiryDate)}</td>
                        <td className="px-3 py-2">{l.hsn ?? '—'}</td>
                        <td className="px-3 py-2 text-right">{l.packages ?? '—'}</td>
                        <td className="px-3 py-2 text-right">{l.mrpPaise === null ? '—' : formatMoney(l.mrpPaise)}</td>
                        <td className="px-3 py-2 text-right">{l.quantity}</td>
                        <td className="px-3 py-2 text-right">{l.freeQty || '—'}</td>
                        <td className="px-3 py-2 text-right">{formatMoney(l.ratePaise)}</td>
                        <td className="px-3 py-2 text-right">{l.gstPercent}%</td>
                        <td className="px-3 py-2 text-right">{formatMoney(l.amountPaise)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="grid border-t border-border p-5">
                <TotalsBlock totals={p.totals} />
              </div>
            </Card>
          </div>
          <ConfirmDialog
            open={confirming}
            onOpenChange={setConfirming}
            title={`Delete purchase ${p.invoiceNumber}?`}
            description="Its batches stop counting as bought."
            confirmLabel="Delete"
            pending={remove.isPending}
            onConfirm={() => remove.mutate(p.id)}
          />
        </>
      ) : null}
    </DataState>
  );
}

function Block({ lines }: { lines: Array<string | null | false> }) {
  const shown = lines.filter((l): l is string => !!l);
  return <div className="space-y-0.5 p-5 text-sm">{shown.length ? shown.map((l) => <p key={l}>{l}</p>) : <p className="text-text-subtle">—</p>}</div>;
}
