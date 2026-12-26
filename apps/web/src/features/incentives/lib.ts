import type { IncentiveCuts, IncentiveDto } from '@edhas/contracts';
import { rupees } from '@/lib/xlsx';

const monthName = (m: string) => new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${m}-01T00:00:00Z`));
export const periodLabel = (r: { fromMonth: string; toMonth: string }) => (r.fromMonth === r.toMonth ? monthName(r.fromMonth) : `${monthName(r.fromMonth)} – ${monthName(r.toMonth)}`);

export type CutsForm = { tds: string; pf: string; other: string; note: string; employerPf: string };

export const cutsForm = (c?: IncentiveCuts): CutsForm => {
  const text = (paise = 0) => String(paise / 100);
  return { tds: text(c?.tdsPaise), pf: text(c?.pfPaise), other: text(c?.otherCutPaise), note: c?.otherCutNote ?? '', employerPf: text(c?.employerPfPaise) };
};

const paise = (v: string) => Math.max(0, Math.round((Number(v) || 0) * 100));
export const cutsOf = (f: CutsForm): IncentiveCuts => ({ tdsPaise: paise(f.tds), pfPaise: paise(f.pf), otherCutPaise: paise(f.other), otherCutNote: f.note.trim() || null, employerPfPaise: paise(f.employerPf) });

export const historyHeader = ['Employee', 'Period', 'Target', 'Achieved', 'Achievement %', 'Rate %', 'Incentive', 'TDS', 'PF', 'Other cut', 'Net', 'Employer PF', 'Status', 'Pay with', 'Paid on', 'Mode', 'Reference', 'Approved by'];

export const historyRows = (rows: IncentiveDto[]) =>
  rows.map((r) => [r.userName, periodLabel(r), rupees(r.targetPaise), rupees(r.achievedPaise), r.percent, r.ratePercent, rupees(r.amountPaise), rupees(r.tdsPaise), rupees(r.pfPaise), rupees(r.otherCutPaise), rupees(r.netPaise), rupees(r.employerPfPaise), r.status, r.salaryMonth ? `${r.salaryMonth} salary` : r.payVia ? 'Separately' : null, r.paidOn, r.payMode, r.reference, r.approvedByName]);
