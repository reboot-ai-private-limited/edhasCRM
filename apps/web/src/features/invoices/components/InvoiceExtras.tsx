'use client';

import type { InvoiceDetailDto } from '@edhas/contracts';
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
        <Button size="sm" variant="secondary" disabled={readOnly} onClick={() => setCorrecting(true)}>Correct batch</Button>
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

function CorrectBatchDialog({ invoice, onClose }: { invoice: InvoiceDetailDto; onClose: () => void }) {
  const [rows, setRows] = useState(() => invoice.lines.map((l) => ({ itemIndex: l.itemIndex, productId: l.productId, productName: l.productName, batchNo: l.batchNo ?? '', expiry: l.expiry ? `${l.expiry.slice(5)}/${l.expiry.slice(0, 4)}` : '' })));
  const [error, setError] = useState<string | null>(null);
  const save = useApiMutation<Array<{ itemIndex: number; batchNo: string; expiry: string }>, null>({
    call: (token, lines) => financeApi.correctBatches(token, invoice.orderId, { lines }),
    invalidates: [keys.invoices.all(), keys.purchases.all()],
    successMessage: 'The batch was corrected.',
    onSuccess: onClose,
  });
  const set = (itemIndex: number, change: { batchNo?: string; expiry?: string }) => setRows((all) => all.map((r) => (r.itemIndex === itemIndex ? { ...r, ...change } : r)));
  const submit = () => {
    // A line left empty (an older invoice not being filled now) is not sent.
    const lines = [];
    for (const r of rows) {
      if (!r.batchNo.trim() && !r.expiry.trim()) continue;
      const expiry = expiryToIso(r.expiry);
      if (!r.batchNo.trim() || !expiry) return setError(`${r.productName}: enter both the batch and the expiry (MM/YYYY).`);
      lines.push({ itemIndex: r.itemIndex, batchNo: r.batchNo.trim(), expiry });
    }
    if (lines.length === 0) return setError('Enter a batch.');
    setError(null);
    save.mutate(lines);
  };
  return (
    <FormDialog title="Correct batch" description="Quantities and amounts do not change." formId="correct-batch" pending={save.isPending} onClose={onClose} onSubmit={submit}>
      {rows.map((r) => (
        <fieldset key={r.itemIndex} className="space-y-2">
          <legend className="text-sm font-medium text-text">{r.productName}</legend>
          <BatchInput label={`Batch no., ${r.productName}`} productId={r.productId} value={r.batchNo} maxLength={BATCH_NO_MAX} onChange={(batchNo, expiry) => set(r.itemIndex, { batchNo, ...(expiry && { expiry }) })} />
          <Input aria-label={`Expiry, ${r.productName}`} placeholder="Expiry MM/YYYY" value={r.expiry} onChange={(e) => set(r.itemIndex, { expiry: e.target.value })} />
        </fieldset>
      ))}
      {error ? <p role="alert" className="text-sm text-danger-fg">{error}</p> : null}
    </FormDialog>
  );
}
