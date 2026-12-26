'use client';

import type { IncentiveDto, IncentiveEligibleDto, IncentivePayVia } from '@edhas/contracts';
import { useState } from 'react';
import { FormDialog } from '@/components/ui/FormDialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { incentivesApi } from '@/lib/api/endpoints/incentives';
import { istDate } from '@/lib/dates';
import { formatMoney } from '@/lib/format';
import { serverFieldErrors } from '@/lib/formErrors';
import { keys } from '@/lib/query/keys';
import { useApiMutation } from '@/lib/query/mutation';
import { cutsForm, cutsOf, periodLabel, type CutsForm } from './lib';

function CutFields({ form, onChange, amountPaise, error }: { form: CutsForm; onChange: (f: CutsForm) => void; amountPaise: number; error: string | undefined }) {
  const cuts = cutsOf(form);
  const money = (key: 'tds' | 'pf' | 'other' | 'employerPf', label: string, message?: string) => (
    <FormField label={label} htmlFor={`cut-${key}`} required={false} error={message}>
      <Input id={`cut-${key}`} type="number" min={0} step="0.01" value={form[key]} onChange={(e) => onChange({ ...form, [key]: e.target.value })} />
    </FormField>
  );
  return (
    <>
      {money('tds', 'Tax / TDS (₹)', error)}
      {money('pf', 'PF cut (₹)')}
      {money('other', 'Other cut (₹)')}
      <FormField label="Other cut is for" htmlFor="cut-note" required={false}>
        <Input id="cut-note" maxLength={60} value={form.note} onChange={(e) => onChange({ ...form, note: e.target.value })} />
      </FormField>
      {money('employerPf', 'Employer’s PF share (₹, company cost)')}
      <p className="text-sm font-medium">Net to employee: {formatMoney(amountPaise - cuts.tdsPaise - cuts.pfPaise - cuts.otherCutPaise)}</p>
    </>
  );
}

/** One approval with its cuts, or several at once with none (they can be added in History). */
export function ApproveDialog({ rows, onClose }: { rows: IncentiveEligibleDto[]; onClose: () => void }) {
  const one = rows.length === 1 ? rows[0]! : null;
  const [payVia, setPayVia] = useState<IncentivePayVia>('SEPARATE');
  const [salaryMonth, setSalaryMonth] = useState(istDate().slice(0, 7));
  const [form, setForm] = useState(() => cutsForm());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const approve = useApiMutation<void, number>({
    call: async (token) => {
      // One at a time, so a refusal names the one it stopped at and the ones before it stand.
      for (const r of rows) await incentivesApi.approve(token, { userId: r.userId, fromMonth: r.fromMonth, toMonth: r.toMonth, payVia, salaryMonth: payVia === 'SALARY' ? salaryMonth : null, ...cutsOf(form) });
      return rows.length;
    },
    invalidates: [keys.incentives.all()],
    successMessage: 'Approved.',
    onSuccess: onClose,
  });
  const total = rows.reduce((n, r) => n + r.amountPaise, 0);
  return (
    <FormDialog
      title="Approve incentive"
      description={one ? `${one.userName}, ${periodLabel(one)}: ${formatMoney(total)}` : `${rows.length} incentives, ${formatMoney(total)}`}
      formId="approve-incentive"
      submitLabel="Approve"
      pending={approve.isPending}
      onClose={onClose}
      onSubmit={() => approve.mutate(undefined, { onError: (e) => setErrors(serverFieldErrors(e)) })}
    >
      <FormField label="Pay" htmlFor="pay-via" required>
        <Select id="pay-via" value={payVia} onValueChange={(v) => setPayVia(v as IncentivePayVia)} options={[{ value: 'SEPARATE', label: 'Separately' }, { value: 'SALARY', label: 'With the salary slip' }]} />
      </FormField>
      {payVia === 'SALARY' ? (
        <FormField label="Salary month" htmlFor="salary-month" required error={errors.salaryMonth}>
          <Input id="salary-month" type="month" value={salaryMonth} onChange={(e) => setSalaryMonth(e.target.value)} />
        </FormField>
      ) : null}
      {one ? <CutFields form={form} onChange={setForm} amountPaise={total} error={errors.tdsPaise} /> : <p className="text-sm text-text-muted">No cuts are applied. Add them in History.</p>}
    </FormDialog>
  );
}

export function RejectDialog({ row, onClose }: { row: IncentiveEligibleDto; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string>();
  const reject = useApiMutation<string, null>({
    call: (token, why) => incentivesApi.reject(token, { userId: row.userId, fromMonth: row.fromMonth, toMonth: row.toMonth, reason: why }),
    invalidates: [keys.incentives.all()],
    successMessage: 'Rejected.',
    onSuccess: onClose,
  });
  return (
    <FormDialog title="Reject incentive" description={`${row.userName}, ${periodLabel(row)}`} formId="reject-incentive" submitLabel="Reject" pending={reject.isPending} onClose={onClose} onSubmit={() => (reason.trim().length < 2 ? setError('Say why.') : reject.mutate(reason.trim()))}>
      <FormField label="Reason" htmlFor="reject-reason" required error={error}>
        <Input id="reject-reason" maxLength={200} value={reason} onChange={(e) => { setError(undefined); setReason(e.target.value); }} />
      </FormField>
    </FormDialog>
  );
}

export function CutsDialog({ incentive, onClose }: { incentive: IncentiveDto; onClose: () => void }) {
  const [form, setForm] = useState(() => cutsForm(incentive));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useApiMutation<void, null>({ call: (token) => incentivesApi.setCuts(token, incentive.id, cutsOf(form)), invalidates: [keys.incentives.all()], successMessage: 'Saved.', onSuccess: onClose });
  return (
    <FormDialog title="Cuts" description={`${incentive.userName}: ${formatMoney(incentive.amountPaise)}`} formId="incentive-cuts" pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate(undefined, { onError: (e) => setErrors(serverFieldErrors(e)) })}>
      <CutFields form={form} onChange={setForm} amountPaise={incentive.amountPaise} error={errors.tdsPaise} />
    </FormDialog>
  );
}

export function PayDialog({ incentive, onClose }: { incentive: IncentiveDto; onClose: () => void }) {
  const [paidOn, setPaidOn] = useState(istDate());
  const [payMode, setPayMode] = useState('Bank transfer');
  const [reference, setReference] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const pay = useApiMutation<void, null>({ call: (token) => incentivesApi.pay(token, incentive.id, { paidOn, payMode, reference: reference.trim() || null }), invalidates: [keys.incentives.all()], successMessage: 'Marked paid.', onSuccess: onClose });
  return (
    <FormDialog title="Mark paid" description={`${incentive.userName}: ${formatMoney(incentive.netPaise)}`} formId="pay-incentive" pending={pay.isPending} onClose={onClose} onSubmit={() => pay.mutate(undefined, { onError: (e) => setErrors(serverFieldErrors(e)) })}>
      <FormField label="Paid on" htmlFor="paid-on" required error={errors.paidOn}>
        <Input id="paid-on" type="date" max={istDate()} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
      </FormField>
      <FormField label="Mode" htmlFor="pay-mode" required error={errors.payMode}>
        <Select id="pay-mode" value={payMode} onValueChange={setPayMode} options={['Bank transfer', 'UPI', 'Cheque', 'Cash'].map((m) => ({ value: m, label: m }))} />
      </FormField>
      <FormField label="Reference" htmlFor="pay-ref" required={false}>
        <Input id="pay-ref" maxLength={80} value={reference} onChange={(e) => setReference(e.target.value)} />
      </FormField>
    </FormDialog>
  );
}
