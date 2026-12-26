'use client';

import type { IncentiveSlabSet } from '@edhas/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DataState } from '@/components/ui/DataState';
import { DataTable } from '@/components/ui/DataTable';
import { FormDialog } from '@/components/ui/FormDialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { SearchableSelect } from '@/components/ui/SearchableSelect';
import { incentivesApi, type SlabSave } from '@/lib/api/endpoints/incentives';
import { toErrorState } from '@/lib/api/toErrorState';
import { serverFieldErrors } from '@/lib/formErrors';
import { authedQueryOptions } from '@/lib/query/factory';
import { keys, staleTime } from '@/lib/query/keys';
import { useApiMutation } from '@/lib/query/mutation';

const describe = (s: IncentiveSlabSet) => (s.off ? 'No incentive' : s.slabs.length === 0 ? 'Not set' : s.slabs.map((x) => `${x.fromPercent}%+ → ${x.ratePercent}%`).join(' · '));

/** One slab table per pay grade, then the employees who differ from their grade. */
export function SlabsTab({ readOnly }: { readOnly: boolean }) {
  const query = useQuery(authedQueryOptions({ queryKey: keys.incentives.slabs(), fetch: (token, signal) => incentivesApi.slabs(token, signal), staleTime: staleTime.live }));
  const [editing, setEditing] = useState<IncentiveSlabSet | 'new' | null>(null);
  const remove = useApiMutation<string, null>({ call: (token, id) => incentivesApi.removeSlabs(token, 'EMPLOYEE', id), invalidates: [keys.incentives.all()], successMessage: 'Back to the pay grade’s slabs.' });

  const table = (rows: IncentiveSlabSet[], header: string) => (
    <DataTable
      rows={rows}
      rowKey={(s) => s.refId}
      columns={[
        { key: 'name', header, render: (s) => <span className="font-medium">{s.name}</span> },
        { key: 'slabs', header: 'Achievement → rate', render: describe },
        {
          key: 'actions',
          header: '',
          render: (s) =>
            readOnly ? null : (
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="secondary" onClick={() => setEditing(s)}>Edit</Button>
                {s.scope === 'EMPLOYEE' ? <Button size="sm" variant="secondary" disabled={remove.isPending} onClick={() => remove.mutate(s.refId)}>Remove</Button> : null}
              </div>
            ),
        },
      ]}
    />
  );

  return (
    <DataState isLoading={query.isLoading} error={query.error ? toErrorState(query.error, () => void query.refetch()) : null} isEmpty={!!query.data && query.data.grades.length === 0 && query.data.employees.length === 0} empty={{ title: 'No slab available', description: 'Add slabs for the pay grades to start paying incentives.' }}>
      <p className="mb-3 text-sm text-text-muted">The rate of the highest slab reached is paid on all achieved sales. Below the lowest slab there is no incentive.</p>
      <Card flat>{table(query.data?.grades ?? [], 'Pay grade')}</Card>
      <div className="mb-2 mt-6 flex items-center justify-between">
        <h2 className="text-base font-semibold">Employees with their own slabs</h2>
        {readOnly ? null : <Button size="sm" onClick={() => setEditing('new')}>Add employee</Button>}
      </div>
      <Card flat>{query.data?.employees.length ? table(query.data.employees, 'Employee') : <p className="p-4 text-sm text-text-muted">Everyone follows their pay grade.</p>}</Card>
      {editing ? <SlabDialog set={editing === 'new' ? null : editing} choices={query.data?.choices ?? []} onClose={() => setEditing(null)} /> : null}
    </DataState>
  );
}

function SlabDialog({ set, choices, onClose }: { set: IncentiveSlabSet | null; choices: Array<{ userId: string; name: string }>; onClose: () => void }) {
  const scope = set?.scope ?? 'EMPLOYEE';
  const [refId, setRefId] = useState(set?.refId ?? '');
  const [off, setOff] = useState(set?.off ?? false);
  const [rows, setRows] = useState(() => (set?.slabs.length ? set.slabs.map((s) => ({ from: String(s.fromPercent), rate: String(s.ratePercent) })) : [{ from: '100', rate: '' }]));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useApiMutation<SlabSave, null>({ call: incentivesApi.saveSlabs, invalidates: [keys.incentives.all()], successMessage: 'Slabs saved.', onSuccess: onClose });
  const change = (i: number, patch: Partial<(typeof rows)[number]>) => {
    setErrors({});
    setRows((all) => all.map((r, n) => (n === i ? { ...r, ...patch } : r)));
  };
  const submit = () => {
    if (!refId) return setErrors({ refId: 'Choose the employee.' });
    const filled = off ? [] : rows.filter((r) => r.rate.trim() !== '');
    if (filled.some((r) => !(Number(r.from) >= 1) || !(Number(r.rate) >= 0 && Number(r.rate) <= 100))) return setErrors({ slabs: 'Achievement from 1%, rate 0 to 100%.' });
    if (scope === 'EMPLOYEE' && !off && filled.length === 0) return setErrors({ slabs: 'Add a slab, or tick No incentive.' });
    save.mutate({ scope, refId, off, slabs: filled.map((r) => ({ fromPercent: Number(r.from), ratePercent: Number(r.rate) })) }, { onError: (e) => setErrors(serverFieldErrors(e)) });
  };
  return (
    <FormDialog title={set ? `Slabs: ${set.name}` : 'Employee slabs'} formId="slabs" pending={save.isPending} onClose={onClose} onSubmit={submit}>
      {set ? null : (
        <FormField label="Employee" htmlFor="slab-employee" required error={errors.refId}>
          <SearchableSelect id="slab-employee" value={refId} onValueChange={setRefId} options={choices.map((c) => ({ value: c.userId, label: c.name }))} />
        </FormField>
      )}
      {scope === 'EMPLOYEE' ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={off} onChange={(e) => setOff(e.target.checked)} /> No incentive for this employee
        </label>
      ) : null}
      {off
        ? null
        : rows.map((r, i) => (
            <div key={i} className="flex items-end gap-2">
              <FormField label="From achievement %" htmlFor={`from-${i}`}>
                <Input id={`from-${i}`} type="number" min={1} value={r.from} onChange={(e) => change(i, { from: e.target.value })} />
              </FormField>
              <FormField label="Rate %" htmlFor={`rate-${i}`}>
                <Input id={`rate-${i}`} type="number" min={0} max={100} step="0.1" value={r.rate} onChange={(e) => change(i, { rate: e.target.value })} />
              </FormField>
              <Button variant="secondary" size="sm" aria-label={`Remove slab ${i + 1}`} onClick={() => setRows((all) => all.filter((_, n) => n !== i))}>✕</Button>
            </div>
          ))}
      {off ? null : <Button variant="secondary" size="sm" onClick={() => setRows((all) => [...all, { from: '', rate: '' }])}>Add slab</Button>}
      {errors.slabs ? <p role="alert" className="text-sm text-danger-fg">{errors.slabs}</p> : null}
    </FormDialog>
  );
}
