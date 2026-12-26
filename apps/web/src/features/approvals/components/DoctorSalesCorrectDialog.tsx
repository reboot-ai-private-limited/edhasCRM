'use client';

import type { DoctorSalesSheetDto } from '@edhas/contracts';
import { useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Dialog } from '@/components/ui/Dialog';
import { FormDialog } from '@/components/ui/FormDialog';
import { FormField } from '@/components/ui/FormField';
import { Input, Textarea } from '@/components/ui/Input';
import { Skeleton } from '@/components/ui/Skeleton';
import { useDoctorSalesSheet, useEditDoctorSales } from '@/features/reports/hooks/useDoctorSales';
import { formatMoney } from '@/lib/format';

/** A blank cell is 0. */
const whole = (s: string): number | null => (s.trim() === '' ? 0 : /^\d{1,9}$/.test(s.trim()) ? Number(s.trim()) : null);
const keyOf = (doctorId: string, productId: string) => `${doctorId}|${productId}`;

/** Admin's correction of an MR's month: opens the grid once every doctor and product has loaded. */
export function DoctorSalesCorrectDialog({ userId, month, onClose }: { userId: string; month: string; onClose: () => void }) {
  const sheet = useDoctorSalesSheet(userId, month);
  if (sheet.data) return <Grid sheet={sheet.data} onClose={onClose} />;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} title="Correct doctor sales" description={sheet.isError ? sheet.error.message : 'Loading every doctor and product…'}>
      {sheet.isError ? null : <Skeleton className="h-40 w-full" />}
    </Dialog>
  );
}

/**
 * The phone's table: a row a doctor (under its area), a column a product, every cell open and a blank is 0. Arrows, Enter and Tab move between
 * cells and a block copied from Excel fills from the cell you are on. Only the cells that differ are sent; a reason is optional.
 */
function Grid({ sheet, onClose }: { sheet: DoctorSalesSheetDto; onClose: () => void }) {
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [needle, setNeedle] = useState('');
  const save = useEditDoctorSales(onClose);
  const grid = useRef<HTMLDivElement>(null);
  const { products, doctors } = sheet;

  const original = (doctorId: string, productId: string): number => doctors.find((d) => d.doctorId === doctorId)?.qty[productId] ?? 0;
  const text = (doctorId: string, productId: string): string => {
    const t = typed[keyOf(doctorId, productId)];
    if (t !== undefined) return t;
    const was = original(doctorId, productId);
    return was > 0 ? String(was) : '';
  };
  const qtyOf = (doctorId: string, productId: string): number => whole(text(doctorId, productId)) ?? original(doctorId, productId);

  const cells = doctors.flatMap((d) => products.map((p) => ({ doctorId: d.doctorId, productId: p.id, was: original(d.doctorId, p.id), text: text(d.doctorId, p.id) })));
  const invalid = cells.filter((c) => whole(c.text) === null);
  const changes = cells.filter((c) => whole(c.text) !== null && whole(c.text) !== c.was).map((c) => ({ doctorId: c.doctorId, productId: c.productId, qty: whole(c.text)! }));
  const canSave = invalid.length === 0 && changes.length > 0;

  const amountOf = (doctorId: string) => products.reduce((n, p) => n + qtyOf(doctorId, p.id) * (p.ptsPaise ?? 0), 0);
  const unitsOf = (productId: string) => doctors.reduce((n, d) => n + qtyOf(d.doctorId, productId), 0);
  const grandPaise = doctors.reduce((n, d) => n + amountOf(d.doctorId), 0);

  // Search hides the doctors that do not match; what was typed in them is kept and still counted.
  const q = needle.trim().toLowerCase();
  const shown = useMemo(() => doctors.filter((d) => !q || `${d.name} ${d.area}`.toLowerCase().includes(q)), [doctors, q]);
  const areas = useMemo(() => {
    const groups: { area: string; doctors: typeof shown }[] = [];
    for (const d of shown) {
      const last = groups[groups.length - 1];
      if (last && last.area === d.area) last.doctors.push(d);
      else groups.push({ area: d.area, doctors: [d] });
    }
    return groups;
  }, [shown]);
  const rowIndex = new Map(shown.map((d, i) => [d.doctorId, i]));

  const cellAt = (row: number, col: number): HTMLInputElement | null => grid.current?.querySelector<HTMLInputElement>(`input[data-row="${row}"][data-col="${col}"]`) ?? null;
  const go = (row: number, col: number, dr: number, dc: number) => cellAt(row + dr, col + dc)?.focus();
  const onKey = (e: KeyboardEvent<HTMLInputElement>, row: number, col: number) => {
    const el = e.currentTarget;
    if (e.key === 'ArrowUp') go(row, col, -1, 0);
    else if (e.key === 'ArrowDown' || e.key === 'Enter') go(row, col, 1, 0);
    else if (e.key === 'ArrowLeft' && el.selectionStart === 0) go(row, col, 0, -1);
    else if (e.key === 'ArrowRight' && el.selectionEnd === el.value.length) go(row, col, 0, 1);
    else return;
    e.preventDefault();
  };
  /** A block copied from Excel (tabs between columns, lines between rows) fills from this cell. */
  const onPaste = (e: ClipboardEvent<HTMLInputElement>, row: number, col: number) => {
    const pasted = e.clipboardData.getData('text');
    if (!/[\t\n]/.test(pasted.trim())) return;
    e.preventDefault();
    const next: Record<string, string> = {};
    pasted
      .trim()
      .split(/\r?\n/)
      .forEach((line, i) =>
        line.split('\t').forEach((cell, j) => {
          const d = shown[row + i];
          const p = products[col + j];
          if (d && p) next[keyOf(d.doctorId, p.id)] = cell.trim();
        }),
      );
    setTyped((t) => ({ ...t, ...next }));
  };

  return (
    <FormDialog
      title="Correct doctor sales"
      description={sheet.status === 'APPROVED' ? "This month is approved; it stays approved with your figures. The MR's figure stays on record beside yours." : "The MR's figure stays on record beside yours."}
      formId="edit-doctor-sales"
      pending={save.isPending}
      disabled={!canSave}
      onClose={onClose}
      wide
      onSubmit={() => save.mutate({ userId: sheet.userId, month: sheet.month, ...(reason.trim() ? { reason: reason.trim() } : {}), lines: changes })}
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <Input aria-label="Search doctors" placeholder="Search doctor or area" className="h-8 max-w-60" value={needle} onChange={(e) => setNeedle(e.target.value)} />
          <span className="text-xs text-text-muted">
            {shown.length} of {doctors.length} doctors
          </span>
        </div>
        <div ref={grid} className="max-h-[55vh] overflow-auto rounded-md border border-border">
          <table className="w-max min-w-full border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                <th className="sticky left-0 top-0 z-30 min-w-44 border-b border-r border-border bg-surface-subtle px-2 py-1.5 text-left text-xs font-medium text-text-muted">Doctor</th>
                {products.map((p) => (
                  <th key={p.id} title={p.sku} className="sticky top-0 z-20 w-24 min-w-24 border-b border-r border-border bg-surface-subtle px-1 py-1.5 text-center text-xs font-semibold leading-tight">
                    {p.name}
                    {p.ptsPaise === null ? <span className="block font-normal text-warning-fg">no PTS</span> : null}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {areas.map((g) => (
                <AreaRows key={g.area} area={g.area} columns={products.length}>
                  {g.doctors.map((d) => {
                    const row = rowIndex.get(d.doctorId)!;
                    return (
                      <tr key={d.doctorId}>
                        <th scope="row" className="sticky left-0 z-10 border-b border-r border-border bg-surface px-2 py-1 text-left font-normal">
                          <span className="block max-w-44 truncate font-semibold">{d.name}</span>
                          <span className="block text-xs tabular-nums text-accent-text">{formatMoney(amountOf(d.doctorId))}</span>
                        </th>
                        {products.map((p, col) => {
                          const was = original(d.doctorId, p.id);
                          const value = text(d.doctorId, p.id);
                          const n = whole(value);
                          const changed = n !== null && n !== was;
                          return (
                            <td key={p.id} className={`border-b border-r border-border p-0.5 ${changed ? 'bg-warning-bg' : ''}`}>
                              <input
                                inputMode="numeric"
                                placeholder="0"
                                data-row={row}
                                data-col={col}
                                aria-label={`${d.name}, ${p.name}`}
                                aria-invalid={n === null}
                                title={changed ? `MR sent ${was}` : undefined}
                                className={`h-8 w-full rounded-sm bg-transparent px-1 text-center tabular-nums outline-none placeholder:text-text-muted focus:bg-accent-soft focus:ring-2 focus:ring-accent ${n === null ? 'ring-2 ring-danger' : ''} ${changed ? 'font-semibold text-warning-fg' : value ? 'font-semibold' : ''}`}
                                value={value}
                                onChange={(e) => setTyped((t) => ({ ...t, [keyOf(d.doctorId, p.id)]: e.target.value }))}
                                onFocus={(e) => e.currentTarget.select()}
                                onKeyDown={(e) => onKey(e, row, col)}
                                onPaste={(e) => onPaste(e, row, col)}
                              />
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </AreaRows>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th className="sticky bottom-0 left-0 z-30 border-r border-t border-border bg-surface-subtle px-2 py-1.5 text-left text-xs font-semibold">
                  Total <span className="tabular-nums text-accent-text">{formatMoney(grandPaise)}</span>
                </th>
                {products.map((p) => (
                  <td key={p.id} className="sticky bottom-0 z-20 border-r border-t border-border bg-surface-subtle px-1 py-1.5 text-center text-xs font-semibold tabular-nums">
                    {unitsOf(p.id)}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="text-xs text-text-muted">Arrow keys or Enter move between figures; you can paste a block from Excel. Changed figures are shaded; a blank is 0.</p>
        {invalid.length > 0 ? (
          <p role="alert" className="text-[13px] text-danger-fg">
            Figures must be whole units, 0 or more.
          </p>
        ) : null}
        <FormField label="Why are you changing it? (optional)" htmlFor="edit-doctor-reason" hint="The approver sees this next to the figures.">
          <Textarea id="edit-doctor-reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
        </FormField>
      </div>
    </FormDialog>
  );
}

function AreaRows({ area, columns, children }: { area: string; columns: number; children: ReactNode }) {
  return (
    <>
      <tr>
        <th colSpan={columns + 1} className="sticky left-0 border-b border-border bg-surface-muted px-2 py-1 text-left text-xs font-semibold text-text-muted">
          {area || 'No area'}
        </th>
      </tr>
      {children}
    </>
  );
}
