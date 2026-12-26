'use client';

import { COMPANY_EXPENSE_CATEGORIES, COMPANY_EXPENSE_LABELS, type CompanyExpenseCategory, type CompanyExpenseDto, type CompanyExpenseInput } from '@edhas/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DataState } from '@/components/ui/DataState';
import { DataTable } from '@/components/ui/DataTable';
import { FormDialog } from '@/components/ui/FormDialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { SearchInput } from '@/components/ui/ListToolbar';
import { PageHeader } from '@/components/ui/PageHeader';
import { Select } from '@/components/ui/Select';
import { companyApi } from '@/lib/api/endpoints/finance';
import { toErrorState } from '@/lib/api/toErrorState';
import { istDate } from '@/lib/dates';
import { financialYearOf } from '@/lib/financial-year';
import { formatDate, formatMoney } from '@/lib/format';
import { focusFirstInvalid, serverFieldErrors } from '@/lib/formErrors';
import { authedQueryOptions } from '@/lib/query/factory';
import { keys, staleTime } from '@/lib/query/keys';
import { useApiMutation } from '@/lib/query/mutation';
import { matchesSearch } from '@/lib/search';
import { useFinancialYear, useIsReadOnly } from '@/lib/useFinancialYear';

/** Rent, courier and the other bills the app does not record elsewhere; they count in Finance on their date. */
export function CompanyExpensesScreen() {
  const { year } = useFinancialYear();
  const readOnly = useIsReadOnly();
  const fy = year ?? financialYearOf(istDate());
  const range = { from: `${fy}-04-01`, to: `${fy + 1}-03-31` };
  const query = useQuery(authedQueryOptions({ queryKey: keys.purchases.expenses(range), fetch: (token, signal) => companyApi.expenses(token, range, signal), staleTime: staleTime.live }));
  const [editing, setEditing] = useState<CompanyExpenseDto | 'new' | null>(null);
  const [deleting, setDeleting] = useState<CompanyExpenseDto | null>(null);
  const remove = useApiMutation<string, null>({ call: companyApi.removeExpense, invalidates: [keys.purchases.all()], successMessage: 'Cost deleted.', onSuccess: () => setDeleting(null) });
  const all = query.data ?? [];
  // The search only narrows the table; the total above keeps covering the whole year.
  const [search, setSearch] = useState('');
  const rows = all.filter((e) => matchesSearch(`${COMPANY_EXPENSE_LABELS[e.category]} ${e.paidTo ?? ''} ${e.note ?? ''}`, search));

  return (
    <>
      <PageHeader title="Company’s other costs" description={`${formatMoney(all.reduce((n, e) => n + e.amountPaise, 0))} in this financial year`} actions={readOnly ? null : <Button onClick={() => setEditing('new')}>Add cost</Button>} />
      {all.length > 0 ? (
        <div className="mb-4">
          <SearchInput value={search} onChange={setSearch} label="Search costs" placeholder="Search category, paid to or note" />
        </div>
      ) : null}
      <Card flat>
        <DataState isLoading={query.isLoading} error={query.error ? toErrorState(query.error, () => void query.refetch()) : null} isEmpty={rows.length === 0} empty={{ title: search ? 'No costs match your search' : 'No company costs yet' }}>
          <DataTable
            rows={rows}
            rowKey={(e) => e.id}
            columns={[
              { key: 'date', header: 'Date', render: (e) => formatDate(e.date) },
              { key: 'category', header: 'Category', render: (e) => COMPANY_EXPENSE_LABELS[e.category] },
              { key: 'paidTo', header: 'Paid to', render: (e) => e.paidTo ?? '—' },
              { key: 'note', header: 'Note', render: (e) => e.note ?? '—' },
              { key: 'bill', header: 'Bill', render: (e) => (e.attachment ? <a href={e.attachment.url} target="_blank" rel="noreferrer" className="text-accent hover:underline">View</a> : '—') },
              { key: 'amount', header: 'Amount', numeric: true, render: (e) => formatMoney(e.amountPaise) },
              {
                key: 'actions',
                header: '',
                render: (e) =>
                  readOnly ? null : (
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="secondary" onClick={() => setEditing(e)}>Edit</Button>
                      <Button size="sm" variant="secondary" onClick={() => setDeleting(e)}>Delete</Button>
                    </div>
                  ),
              },
            ]}
          />
        </DataState>
      </Card>
      {editing ? <ExpenseDialog expense={editing === 'new' ? null : editing} onClose={() => setEditing(null)} /> : null}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete this cost?"
        description={deleting ? `${COMPANY_EXPENSE_LABELS[deleting.category]}, ${formatMoney(deleting.amountPaise)}, ${formatDate(deleting.date)}` : ''}
        confirmLabel="Delete"
        pending={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting.id)}
      />
    </>
  );
}

function ExpenseDialog({ expense, onClose }: { expense: CompanyExpenseDto | null; onClose: () => void }) {
  const [form, setForm] = useState(() => ({ date: expense?.date ?? istDate(), category: expense?.category ?? ('RENT' as CompanyExpenseCategory), amount: expense ? String(expense.amountPaise / 100) : '', paidTo: expense?.paidTo ?? '', note: expense?.note ?? '' }));
  const [file, setFile] = useState<File | null>(null);
  // Kept once saved, so a failed upload can be retried without adding the expense twice.
  const [savedId, setSavedId] = useState(expense?.id ?? null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useApiMutation<CompanyExpenseInput, CompanyExpenseDto>({
    call: async (token, body) => {
      const saved = await companyApi.saveExpense(token, savedId, body);
      setSavedId(saved.id);
      if (!file) return saved;
      const data = new FormData();
      data.append('file', file);
      return companyApi.attach(token, saved.id, data);
    },
    invalidates: [keys.purchases.all()],
    successMessage: 'Cost saved.',
    onSuccess: onClose,
  });
  const set = (patch: Partial<typeof form>) => {
    setErrors({});
    setForm((f) => ({ ...f, ...patch }));
  };
  const submit = () => {
    const amountPaise = Math.round(Number(form.amount) * 100);
    const found: Record<string, string> = {};
    if (!form.date) found.date = 'Choose the date.';
    if (!(amountPaise > 0)) found.amountPaise = 'Enter the amount.';
    if (Object.keys(found).length > 0) {
      setErrors(found);
      focusFirstInvalid();
      return;
    }
    save.mutate({ date: form.date, category: form.category, amountPaise, paidTo: form.paidTo.trim() || null, note: form.note.trim() || null }, { onError: (e) => setErrors(serverFieldErrors(e)) });
  };
  return (
    <FormDialog title={expense ? 'Edit company cost' : 'Add company cost'} description="Not for salary, TA/DA, gifts or stock purchases: those count by themselves." formId="company-expense" pending={save.isPending} onClose={onClose} onSubmit={submit}>
      <FormField label="Date" htmlFor="cost-date" required error={errors.date}>
        <Input id="cost-date" type="date" aria-invalid={Boolean(errors.date)} value={form.date} onChange={(e) => set({ date: e.target.value })} />
      </FormField>
      <FormField label="Category" htmlFor="cost-category" required>
        <Select id="cost-category" value={form.category} onValueChange={(v) => set({ category: v as CompanyExpenseCategory })} options={COMPANY_EXPENSE_CATEGORIES.map((c) => ({ value: c, label: COMPANY_EXPENSE_LABELS[c] }))} />
      </FormField>
      <FormField label="Amount (₹)" htmlFor="cost-amount" required error={errors.amountPaise}>
        <Input id="cost-amount" type="number" min={0} step="0.01" aria-invalid={Boolean(errors.amountPaise)} value={form.amount} onChange={(e) => set({ amount: e.target.value })} />
      </FormField>
      <FormField label="Paid to" htmlFor="cost-paidTo" required={false}>
        <Input id="cost-paidTo" maxLength={120} value={form.paidTo} onChange={(e) => set({ paidTo: e.target.value })} />
      </FormField>
      <FormField label="Note" htmlFor="cost-note" required={false}>
        <Input id="cost-note" maxLength={400} value={form.note} onChange={(e) => set({ note: e.target.value })} />
      </FormField>
      <FormField label="Bill (PDF, JPG or PNG)" htmlFor="cost-bill" required={false}>
        <input id="cost-bill" type="file" accept="application/pdf,image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-sm" />
      </FormField>
    </FormDialog>
  );
}
