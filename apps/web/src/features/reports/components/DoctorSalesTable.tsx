'use client';

import type { DoctorSalesDoctorDto, DoctorSalesTotalsDto } from '@edhas/contracts';
import { useState } from 'react';
import { Dialog } from '@/components/ui/Dialog';
import { formatMoney } from '@/lib/format';

export type DoctorSalesRow = DoctorSalesDoctorDto & { mr?: string };

/** Doctors with what they brought and what was spent on them; a click opens the products. */
export function DoctorSalesTable({ rows, totals }: { rows: DoctorSalesRow[]; totals: DoctorSalesTotalsDto }) {
  const [open, setOpen] = useState<DoctorSalesRow | null>(null);
  const withMr = rows.some((r) => r.mr);
  const share = (cost: number, sales: number) => (sales > 0 ? `${Math.round((cost * 100) / sales)}%` : '—');
  const num = 'px-3 py-2 text-right tabular-nums';
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-left text-xs text-text-muted">
            {withMr ? <th className="px-3 py-2 font-medium">MR</th> : null}
            <th className="px-3 py-2 font-medium">Doctor</th>
            <th className="px-3 py-2 font-medium">Area</th>
            {['Units', 'Sales', 'Services', 'Gifts', 'Sales − cost', 'Cost %', 'Year sales', 'Year cost'].map((h) => (
              <th key={h} className="px-3 py-2 text-right font-medium">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.mr ?? ''}${r.doctorId}`} className="border-b border-border">
              {withMr ? <td className="px-3 py-2">{r.mr}</td> : null}
              <td className="px-3 py-2">
                <button type="button" className="text-left font-medium underline" onClick={() => setOpen(r)}>{r.name}</button>
                <div className="text-xs text-text-muted">{[r.specialty, r.clinicName].filter(Boolean).join(' · ')}</div>
              </td>
              <td className="px-3 py-2">{r.area}</td>
              <td className={num}>{r.qty}</td>
              <td className={num}>{formatMoney(r.amountPaise)}</td>
              <td className={num}>{formatMoney(r.cost.servicesPaise)}</td>
              <td className={num}>{formatMoney(r.cost.giftsPaise)}</td>
              <td className={num}>{formatMoney(r.amountPaise - r.cost.costPaise)}</td>
              <td className={num}>{share(r.cost.costPaise, r.amountPaise)}</td>
              <td className={num}>{formatMoney(r.year.amountPaise)}</td>
              <td className={num}>{formatMoney(r.year.costPaise)}</td>
            </tr>
          ))}
          <tr className="font-semibold">
            <td className="px-3 py-2" colSpan={withMr ? 3 : 2}>Total</td>
            <td className={num}>{totals.qty}</td>
            <td className={num}>{formatMoney(totals.amountPaise)}</td>
            <td className={num}>{formatMoney(totals.servicesPaise)}</td>
            <td className={num}>{formatMoney(totals.giftsPaise)}</td>
            <td className={num}>{formatMoney(totals.amountPaise - totals.costPaise)}</td>
            <td className={num}>{share(totals.costPaise, totals.amountPaise)}</td>
            <td colSpan={2} />
          </tr>
        </tbody>
      </table>
      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)} title={open?.name ?? ''} description="Products sold through this doctor in the month.">
        <table className="w-full text-sm">
          <tbody>
            {open?.lines.map((l) => (
              <tr key={l.product.id} className="border-b border-border">
                <td className="py-2">
                  {l.product.name}
                  {l.managerEdit ? <div className="text-xs text-warning-fg">{`Adjusted by ${l.managerEdit.by.name}: ${l.managerEdit.reason}. MR entered ${l.managerEdit.originalQty}.`}</div> : null}
                </td>
                <td className={num}>{`${l.qty} × ${l.ptsPaise === null ? 'no PTS' : formatMoney(l.ptsPaise)}`}</td>
                <td className={num}>{formatMoney(l.amountPaise)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Dialog>
    </div>
  );
}
