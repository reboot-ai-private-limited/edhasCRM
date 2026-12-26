import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import type { OfficeRole } from '../../lib/onboarding';
import { ROLE_LABEL } from '../../lib/user';
import { Grid, StepFrame, type StepProps } from './StepFrame';

const ROLES: OfficeRole[] = ['ADMIN', 'HR', 'ACCOUNTANT'];

/** The office version of the work step: what the person may do in the portal, and what they are called. No HQ, manager or pay grade. */
export function OfficeWorkStep({ form, update, errors }: StepProps) {
  return (
    <StepFrame title="Role and job title">
      <Grid>
        <FormField label="Role" htmlFor="o-role" error={errors['officeRole']}>
          <Select
            id="o-role"
            value={form.officeRole}
            // An Admin is usually not paid through payroll; HR and the Accountant are. The Pay step can change it.
            onValueChange={(v) => update({ officeRole: v as OfficeRole, onPayroll: v !== 'ADMIN' })}
            options={ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }))}
            placeholder="Choose a role"
            aria-invalid={errors['officeRole'] ? true : undefined}
          />
        </FormField>
        <FormField label="Job title (optional)" htmlFor="o-title">
          <Input id="o-title" maxLength={100} value={form.jobTitle} onChange={(e) => update({ jobTitle: e.target.value })} />
        </FormField>
        <FormField label="Email (optional)" htmlFor="o-email" error={errors['email']} hint="Password reset codes are sent here.">
          <Input id="o-email" type="email" value={form.email} onChange={(e) => update({ email: e.target.value })} aria-invalid={errors['email'] ? true : undefined} />
        </FormField>
      </Grid>
    </StepFrame>
  );
}
