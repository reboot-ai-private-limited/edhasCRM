'use client';

import type { UserDetailDto } from '@edhas/contracts';
import { useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { useCtcHistory } from '../hooks/useCtc';
import { useUpdateUser } from '../hooks/useUsers';
import { PAY_FLAG_LABEL, PAY_FLAG_TONE, mayChangePay } from '../lib/payFlags';
import { AddressSection } from './AddressSection';
import { BankSection } from './BankSection';
import { BasicSection } from './BasicSection';
import { CompensationTab } from './CompensationTab';
import { DocumentsSection } from './DocumentsSection';
import { Field, FieldList, SectionCard, SectionForm } from './SectionCard';

/** An office account's own details: the same sections as a field employee's, without territory, team, targets or pay grade. */
export function OfficeProfile({ user, actorRole, readOnly }: { user: UserDetailDto; actorRole: string | undefined; readOnly: boolean }) {
  const onPayroll = user.profile?.onPayroll ?? false;
  const payLocked = readOnly || !mayChangePay(actorRole, user.role);
  return (
    <div className="space-y-6">
      <BasicSection user={user} readOnly={readOnly} />
      <AddressSection user={user} readOnly={readOnly} />
      <DocumentsSection user={user} readOnly={readOnly} />
      <PayrollSection user={user} readOnly={payLocked} />
      <BankSection user={user} readOnly={payLocked} />
      {onPayroll ? <CompensationTab user={user} readOnly={payLocked} /> : null}
    </div>
  );
}

function PayrollSection({ user, readOnly }: { user: UserDetailDto; readOnly: boolean }) {
  const onPayroll = user.profile?.onPayroll ?? false;
  const history = useCtcHistory(user.id);
  const flags = !onPayroll
    ? (['NOT_ON_PAYROLL'] as const)
    : [...(history.data?.length === 0 ? (['CTC_NOT_SET'] as const) : []), ...(user.profile?.bankDetails ? [] : (['BANK_MISSING'] as const))];
  return (
    <SectionCard
      title="Payroll"
      description="Office staff are paid the full month; take unpaid days off the salary draft by hand."
      readOnly={readOnly}
      view={
        <FieldList>
          <Field label="On payroll">
            <span className="inline-flex flex-wrap items-center gap-2">
              {onPayroll ? 'Yes' : 'No'}
              {flags.map((f) => (
                <Badge key={f} tone={PAY_FLAG_TONE[f]}>{PAY_FLAG_LABEL[f]}</Badge>
              ))}
            </span>
          </Field>
          <Field label="Job title">{user.profile?.jobTitle}</Field>
        </FieldList>
      }
      renderForm={(close) => <PayrollForm user={user} onDone={close} />}
    />
  );
}

function PayrollForm({ user, onDone }: { user: UserDetailDto; onDone: () => void }) {
  const [onPayroll, setOnPayroll] = useState(user.profile?.onPayroll ?? false);
  const [jobTitle, setJobTitle] = useState(user.profile?.jobTitle ?? '');
  const update = useUpdateUser(user.id, onDone);
  return (
    <SectionForm pending={update.isPending} onCancel={onDone} onSubmit={() => update.mutate({ onPayroll, jobTitle: jobTitle.trim() || null })}>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 accent-[var(--color-accent)]" checked={onPayroll} onChange={(e) => setOnPayroll(e.target.checked)} />
        On payroll
      </label>
      <FormField label="Job title" htmlFor="office-title" hint="Optional. Printed on the salary slip.">
        <Input id="office-title" maxLength={100} value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} />
      </FormField>
    </SectionForm>
  );
}
