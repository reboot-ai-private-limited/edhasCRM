import { useEffect } from 'react';
import { FormField } from '@/components/ui/FormField';
import { Select } from '@/components/ui/Select';
import { useCtcEditor } from '../../hooks/useCtcEditor';
import { usePayBands } from '../../hooks/useMasterData';
import { CtcBreakdown } from '../ctc/CtcBreakdown';
import { CtcSummaryCard } from '../ctc/CtcSummaryCard';
import { StepFrame, type StepProps } from './StepFrame';

/** Pay grade, then the CTC and Basic % with the same grouped breakdown as the CTC screen. The CTC is optional: leave it empty to set it later. */
export function CompensationStep({
  form,
  update,
  errors,
  onProblem,
}: StepProps & {
  /** Tells the wizard when the server refuses the numbers as they stand (e.g. the lines add up to more than the CTC). */
  onProblem: (problem: string | null) => void;
}) {
  const payBands = usePayBands();
  const editor = useCtcEditor(form.ctc, form.structure);
  const { previewError } = editor;

  useEffect(() => {
    onProblem(form.ctc.trim() && previewError ? previewError : null);
    return () => onProblem(null);
  }, [form.ctc, previewError, onProblem]);

  return (
    <StepFrame title={form.office ? 'Salary' : 'Pay grade and CTC'}>
      {form.office ? (
        <label className="mb-6 flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-[var(--color-accent)]" checked={form.onPayroll} onChange={(e) => update({ onPayroll: e.target.checked })} />
          On payroll (the company pays this person a salary)
        </label>
      ) : null}
      {form.office ? null : <div className="mb-6 max-w-sm">
        <FormField label="Pay grade" htmlFor="c-grade" error={errors['payBandId']}>
          <Select
            id="c-grade"
            value={form.payBandId}
            onValueChange={(v) => update({ payBandId: v })}
            options={[...(payBands.data ?? [])]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((b) => ({ value: b.id, label: b.name }))}
            placeholder={payBands.isLoading ? 'Loading…' : 'Choose a pay grade'}
            aria-invalid={errors['payBandId'] ? true : undefined}
          />
        </FormField>
      </div>}
      {form.office && !form.onPayroll ? null : <div className="space-y-6">
        <CtcSummaryCard
          compact
          ctc={form.ctc}
          onCtcChange={(ctc) => update({ ctc })}
          structure={form.structure}
          onStructureChange={(structure) => update({ structure })}
          editor={editor}
          errors={errors}
        />
        {form.ctc.trim() !== '' && editor.rows.length > 0 ? (
          <CtcBreakdown
            editor={editor}
            structure={form.structure}
            onStructureChange={(structure) => update({ structure })}
          />
        ) : (
          <p className="text-sm text-text-muted">
            The CTC is optional here. Leave it empty to set it later from the employee's profile.
          </p>
        )}
      </div>}
    </StepFrame>
  );
}
