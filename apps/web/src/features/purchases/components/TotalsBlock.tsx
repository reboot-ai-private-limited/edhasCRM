import type { PurchaseTotals } from '@edhas/contracts';
import { formatMoney } from '@/lib/format';

/** Taxable value, tax by rate (IGST, or CGST + SGST), freight, round-off and total. */
export function TotalsBlock({ totals }: { totals: PurchaseTotals }) {
  const rows: Array<[string, number]> = [['Taxable value', totals.taxablePaise]];
  for (const t of totals.taxes) {
    if (totals.interState) rows.push([`IGST ${t.gstPercent}%`, t.gstPaise]);
    // Half each; an odd paisa goes to CGST.
    else rows.push([`CGST ${t.gstPercent / 2}%`, Math.ceil(t.gstPaise / 2)], [`SGST ${t.gstPercent / 2}%`, Math.floor(t.gstPaise / 2)]);
  }
  if (totals.freightPaise) rows.push(['Freight and other charges', totals.freightPaise]);
  rows.push(['Round-off', totals.roundOffPaise]);
  return (
    <dl className="w-full max-w-sm space-y-1 justify-self-end text-sm">
      {rows.map(([label, paise]) => (
        <div key={label} className="flex justify-between gap-4">
          <dt className="text-text-muted">{label}</dt>
          <dd className="tabular-nums">{formatMoney(paise)}</dd>
        </div>
      ))}
      <div className="flex justify-between gap-4 border-t border-border pt-2 text-base font-semibold">
        <dt>Total</dt>
        <dd className="tabular-nums">{formatMoney(totals.totalPaise)}</dd>
      </div>
    </dl>
  );
}
