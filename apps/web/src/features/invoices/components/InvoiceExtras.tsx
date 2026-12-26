'use client';

import type { CorrectBatchesDto, InvoiceDetailDto } from '@edhas/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { FormDialog } from '@/components/ui/FormDialog';
import { Input } from '@/components/ui/Input';
import { BatchInput } from '@/features/purchases/components/BatchInput';
import { BATCH_NO_MAX, expiryToIso } from '@/features/reports/lib/orderForm';
import { financeApi } from '@/lib/api/endpoints/finance';
import { useSession } from '@/lib/auth/SessionProvider';
import { formatDateTime, formatMoney } from '@/lib/format';
import { authedQueryOptions } from '@/lib/query/factory';
import { keys, staleTime } from '@/lib/query/keys';
import { useApiMutation } from '@/lib/query/mutation';
import { useIsReadOnly } from '@/lib/useFinancialYear';

const STATUS = { MATCHED: '', NO_BATCH: 'No batch', NOT_PURCHASED: 'Batch not in purchases' } as const;

/** Beside the printed invoice, never on paper: correcting batches, what was corrected, and (Admin only) the profit on it. */
export function InvoiceExtras({ invoice }: { invoice: InvoiceDetailDto }) {
  const { user } = useSession();
  const readOnly = useIsReadOnly();
  const [correcting, setCorrecting] = useState(false);
  const admin = user?.role === 'ADMIN';
  const profit = useQuery(
    authedQueryOptions({ queryKey: keys.purchases.invoiceProfit(invoice.orderId), fetch: (token, signal) => financeApi.invoiceProfit(token, invoice.orderId, signal), staleTime: staleTime.live, enabled: admin }),
  );

  return (
    <div data-print-hide className="mx-auto mb-4 max-w-4xl space-y-3">
      <div className="flex justify-end">
        <Button size="sm" variant="secondary" disabled={readOnly} onClick={() => setCorrecting(true)}>Add or correct batches</Button>
      </div>
      {admin && profit.data ? (
        <Card title={`Profit ${formatMoney(profit.data.totals.profitPaise)}`} description={profit.data.totals.pendingSalesPaise ? `${formatMoney(profit.data.totals.pendingSalesPaise)} of sales has no cost yet and is not counted.` : 'Sales without GST, less what the batches cost.'}>
          <ul className="divide-y divide-border text-sm">
            {profit.data.lines.map((l) => (
              <li key={`${l.productName}-${l.batchNo}-${l.units}-${l.salesPaise}`} className="flex flex-wrap justify-between gap-2 px-5 py-2">
                <span>{`${l.productName} · ${l.batchNo ?? '—'} · ${l.units} units`}</span>
                <span className="tabular-nums">
                  {l.costPaise === null ? (
                    <span className="text-warning-fg">{STATUS[l.status]}</span>
                  ) : (
                    `${formatMoney(l.salesPaise)} − ${formatMoney(l.costPaise)} = ${formatMoney(l.profitPaise ?? 0)}`
                  )}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
      {invoice.batchChanges.length > 0 ? (
        <ul className="text-xs text-text-subtle">
          {invoice.batchChanges.map((c) => (
            <li key={`${c.at}-${c.productName}-${c.to}`}>{`${c.byName} changed ${c.productName} batch from ${c.from} to ${c.to}, ${formatDateTime(c.at)}`}</li>
          ))}
        </ul>
      ) : null}
      {correcting ? <CorrectBatchDialog invoice={invoice} onClose={() => setCorrecting(false)} /> : null}
    </div>
  );
}

const toMonthYear = (iso: string) => (iso ? `${iso.slice(5)}/${iso.slice(0, 4)}` : '');

interface BatchRow {
  key: number;
  batchNo: string;
  expiry: string;
  quantity: string;
}

/** The batches of each product on the invoice: edit, add (a line supplied from two or more) or remove. The units must add up to what was supplied. */
function CorrectBatchDialog({ invoice, onClose }: { invoice: InvoiceDetailDto; onClose: () => void }) {
  const [nextKey, setNextKey] = useState(1000);
  const [lines, setLines] = useState(() =>
    invoice.lines.map((l) => {
      const units = l.suppliedQty + l.freeQty;
      const rows: BatchRow[] = (l.batches.length ? l.batches : [{ batchNo: '', expiry: '', quantity: units }]).map((b, key) => ({ key, batchNo: b.batchNo, expiry: toMonthYear(b.expiry), quantity: String(b.quantity) }));
      return { itemIndex: l.itemIndex, productId: l.productId, productName: l.productName, units, rows };
    }),
  );
  const [error, setError] = useState<string | null>(null);
  const save = useApiMutation<CorrectBatchesDto['lines'], null>({
    call: (token, body) => financeApi.correctBatches(token, invoice.orderId, { lines: body }),
    invalidates: [keys.invoices.all(), keys.purchases.all()],
    successMessage: 'The batches were saved.',
    onSuccess: onClose,
  });
  const change = (itemIndex: number, rows: (current: BatchRow[]) => BatchRow[]) => setLines((all) => all.map((l) => (l.itemIndex === itemIndex ? { ...l, rows: rows(l.rows) } : l)));
  const set = (itemIndex: number, key: number, patch: Partial<BatchRow>) => change(itemIndex, (rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const add = (itemIndex: number, units: number) => {
    change(itemIndex, (rows) => [...rows, { key: nextKey, batchNo: '', expiry: '', quantity: String(Math.max(0, units - rows.reduce((n, r) => n + (Number(r.quantity) || 0), 0)) || '') }]);
    setNextKey(nextKey + 1);
  };
  const submit = () => {
    const body: CorrectBatchesDto['lines'] = [];
    for (const l of lines) {
      // A product left empty (an older invoice not being filled now) is not sent.
      if (l.rows.every((r) => !r.batchNo.trim() && !r.expiry.trim())) continue;
      const batches = [];
      for (const r of l.rows) {
        const expiry = expiryToIso(r.expiry);
        const quantity = l.rows.length === 1 ? l.units : Number(r.quantity);
        if (!r.batchNo.trim() || !expiry) return setError(`${l.productName}: enter both the batch and the expiry (MM/YYYY).`);
        if (!Number.isInteger(quantity) || quantity < 1) return setError(`${l.productName}: enter the units of each batch.`);
        batches.push({ batchNo: r.batchNo.trim(), expiry, quantity });
      }
      const total = batches.reduce((n, b) => n + b.quantity, 0);
      if (total !== l.units) return setError(`${l.productName}: the batches add up to ${total} units, but ${l.units} were supplied.`);
      body.push({ itemIndex: l.itemIndex, batches });
    }
    if (body.length === 0) return setError('Enter a batch.');
    setError(null);
    save.mutate(body);
  };
  return (
    <FormDialog title="Batches" description="Amounts and GST do not change." formId="correct-batch" pending={save.isPending} onClose={onClose} onSubmit={submit}>
      {lines.map((l) => (
        <fieldset key={l.itemIndex} className="space-y-2">
          <legend className="text-sm font-medium text-text">{`${l.productName} · ${l.units} units`}</legend>
          {l.rows.map((r, n) => (
            <div key={r.key} className="space-y-2 border-l-2 border-border pl-3">
              <BatchInput label={`Batch no., ${l.productName} ${n + 1}`} productId={l.productId} value={r.batchNo} maxLength={BATCH_NO_MAX} onChange={(batchNo, expiry) => set(l.itemIndex, r.key, { batchNo, ...(expiry && { expiry }) })} />
              <Input aria-label={`Expiry, ${l.productName} ${n + 1}`} placeholder="Expiry MM/YYYY" value={r.expiry} onChange={(e) => set(l.itemIndex, r.key, { expiry: e.target.value })} />
              {l.rows.length > 1 ? (
                <div className="flex items-center gap-2">
                  <Input type="number" min={1} aria-label={`Units, ${l.productName} ${n + 1}`} placeholder="Units" value={r.quantity} onChange={(e) => set(l.itemIndex, r.key, { quantity: e.target.value })} />
                  <Button type="button" size="sm" variant="secondary" onClick={() => change(l.itemIndex, (rows) => rows.filter((x) => x.key !== r.key))}>Remove</Button>
                </div>
              ) : null}
            </div>
          ))}
          <Button type="button" size="sm" variant="secondary" disabled={l.rows.length >= Math.min(l.units, 20)} onClick={() => add(l.itemIndex, l.units)}>Add batch</Button>
        </fieldset>
      ))}
      {error ? <p role="alert" className="text-sm text-danger-fg">{error}</p> : null}
    </FormDialog>
  );
}
