'use client';

import type { SupplierDto, SupplierInput } from '@edhas/contracts';
import { useState } from 'react';
import { FormDialog } from '@/components/ui/FormDialog';
import { FormField } from '@/components/ui/FormField';
import { Input, Textarea } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { useSaveSupplier } from '../hooks/usePurchases';

const FIELDS: Array<[keyof SupplierInput, string]> = [
  ['name', 'Name'],
  ['address', 'Address'],
  ['gstin', 'GSTIN'],
  ['stateName', 'State'],
  ['stateCode', 'State code'],
  ['phone', 'Contact'],
  ['email', 'Email'],
  ['bankName', 'Bank'],
  ['bankAccount', 'Account no.'],
  ['bankIfsc', 'Branch & IFSC'],
  ['declaration', 'Declaration on their invoices'],
];

/** Adds a supplier to the master, or changes one. Used on the Suppliers tab and from inside the purchase form. */
export function SupplierDialog({ supplier, onClose, onSaved }: { supplier: SupplierDto | null; onClose: () => void; onSaved?: (saved: SupplierDto) => void }) {
  const [values, setValues] = useState<Record<keyof SupplierInput, string>>(() => Object.fromEntries(FIELDS.map(([k]) => [k, supplier?.[k] ?? ''])) as Record<keyof SupplierInput, string>);
  const [status, setStatus] = useState<SupplierDto['status']>(supplier?.status ?? 'active');
  const save = useSaveSupplier((saved) => {
    onSaved?.(saved);
    onClose();
  });
  const submit = () => {
    const body = Object.fromEntries(FIELDS.map(([k]) => [k, values[k].trim() || null])) as unknown as SupplierInput;
    save.mutate({ id: supplier?.id ?? null, body: { ...body, name: values.name.trim(), status } });
  };
  return (
    <FormDialog title={supplier ? 'Edit supplier' : 'New supplier'} formId="supplier-form" pending={save.isPending} disabled={values.name.trim().length < 2} onClose={onClose} onSubmit={submit}>
      {FIELDS.map(([key, label]) => (
        <FormField key={key} label={label} htmlFor={`supplier-${key}`}>
          {key === 'address' || key === 'declaration' ? (
            <Textarea id={`supplier-${key}`} value={values[key]} onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))} />
          ) : (
            <Input id={`supplier-${key}`} value={values[key]} onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))} />
          )}
        </FormField>
      ))}
      {supplier ? (
        <FormField label="Status" htmlFor="supplier-status">
          <Select id="supplier-status" value={status} onValueChange={(v) => setStatus(v as SupplierDto['status'])} options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} />
        </FormField>
      ) : null}
    </FormDialog>
  );
}
