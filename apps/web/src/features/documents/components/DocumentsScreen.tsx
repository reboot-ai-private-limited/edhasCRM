'use client';

import type { CompanyDocumentDto } from '@edhas/contracts';
import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { FilePreviewDialog } from '@/components/ui/FilePreviewDialog';
import { FileThumb } from '@/components/ui/FileThumb';
import { DataState } from '@/components/ui/DataState';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { PageHeader } from '@/components/ui/PageHeader';
import { SearchableSelect } from '@/components/ui/SearchableSelect';
import { useDesignations } from '@/features/people/hooks/useMasterData';
import { useAllFieldEmployees } from '@/features/people/hooks/useUsers';
import { toErrorState } from '@/lib/api/toErrorState';
import { formatDateTime } from '@/lib/format';
import { useIsReadOnly } from '@/lib/useFinancialYear';
import { useDocuments, useRemoveDocument } from '../hooks/useDocuments';
import { sizeLabel } from '@/lib/format';
import { CATEGORY_LABEL, filterDocuments, NO_DOCUMENT_FILTERS, type DocumentFilters } from '../lib/documents';
import { DocumentFormDialog } from './DocumentFormDialog';

const kindOf = (d: CompanyDocumentDto) => (d.fileKind === 'pdf' ? 'pdf' : 'image');

/** The document library (Admin): files employees see in the Docs tab of the phone app. */
export function DocumentsScreen() {
  const readOnly = useIsReadOnly();
  const list = useDocuments();
  const [adding, setAdding] = useState(false);
  const [preview, setPreview] = useState<CompanyDocumentDto | null>(null);
  const [removing, setRemoving] = useState<CompanyDocumentDto | null>(null);
  const remove = useRemoveDocument(() => setRemoving(null));
  const people = useAllFieldEmployees(true);
  const designations = useDesignations();
  const [filters, setFilters] = useState<DocumentFilters>(NO_DOCUMENT_FILTERS);
  const designationOfUser = useMemo(() => new Map((people.data ?? []).map((u) => [u.id, u.designationId])), [people.data]);
  const all = list.data ?? [];
  const rows = filterDocuments(all, filters, (id) => designationOfUser.get(id) ?? null);
  const filtered = Object.values(filters).some((v) => v !== 'all');
  const set = (key: keyof DocumentFilters) => (value: string) => setFilters((f) => ({ ...f, [key]: value }));

  const columns: readonly Column<CompanyDocumentDto>[] = [
    {
      key: 'title',
      header: 'Document',
      render: (d) => (
        <div className="flex items-center gap-3">
          <FileThumb title={d.title} url={d.url} kind={kindOf(d)} onOpen={() => setPreview(d)} />
          <div>
            <button
              type="button"
              onClick={() => setPreview(d)}
              className="text-left font-medium hover:text-accent hover:underline"
            >
              {d.title}
            </button>
            <p className="text-xs text-text-subtle">
              {d.fileKind.toUpperCase()} · {sizeLabel(d.sizeBytes)}
            </p>
          </div>
        </div>
      ),
    },
    { key: 'category', header: 'Category', render: (d) => CATEGORY_LABEL[d.category] },
    {
      key: 'for',
      header: 'For',
      render: (d) =>
        d.everyone ? (
          <Badge tone="success">Everyone</Badge>
        ) : (
          <Badge tone="neutral">{`${d.userIds?.length ?? 0} ${d.userIds?.length === 1 ? 'person' : 'people'}`}</Badge>
        ),
    },
    { key: 'added', header: 'Added', render: (d) => formatDateTime(d.uploadedAt) },
    {
      key: 'actions',
      header: '',
      className: 'w-24 text-right',
      render: (d) => (
        <Button variant="ghost" size="sm" disabled={readOnly} onClick={() => setRemoving(d)}>
          Remove
        </Button>
      ),
    },
  ];

  return (
    <>
      <FilePreviewDialog
        file={preview ? { title: preview.title, url: preview.url, kind: kindOf(preview) } : null}
        onClose={() => setPreview(null)}
      />
      <PageHeader
        title="Documents"
        description="Files for the Docs tab of the phone app: policies, circulars, forms. Share with every field employee or with chosen people. Payslips appear there on their own once payroll is finalized."
        actions={
          <Button disabled={readOnly} onClick={() => setAdding(true)}>
            Add document
          </Button>
        }
      />
      {all.length > 0 ? (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="w-56">
            <SearchableSelect aria-label="Person" value={filters.person} onValueChange={set('person')} searchPlaceholder="Search people" options={[{ value: 'all', label: 'All people' }, ...(people.data ?? []).map((u) => ({ value: u.id, label: `${u.name} · ${u.employeeCode}` }))]} />
          </div>
          <div className="w-48">
            <SearchableSelect aria-label="Designation" value={filters.designation} onValueChange={set('designation')} searchPlaceholder="Search designations" options={[{ value: 'all', label: 'All designations' }, ...(designations.data ?? []).map((d) => ({ value: d.id, label: d.name }))]} />
          </div>
          <div className="w-56">
            <SearchableSelect aria-label="Category" value={filters.category} onValueChange={set('category')} searchPlaceholder="Search categories" options={[{ value: 'all', label: 'All categories' }, ...Object.entries(CATEGORY_LABEL).map(([value, label]) => ({ value, label }))]} />
          </div>
          {filtered ? <Button variant="ghost" size="sm" onClick={() => setFilters(NO_DOCUMENT_FILTERS)}>Clear filters</Button> : null}
          <span className="text-sm text-text-muted">{`${rows.length} of ${all.length}`}</span>
        </div>
      ) : null}
      <DataState
        isLoading={list.isLoading}
        error={list.error ? toErrorState(list.error, () => void list.refetch()) : null}
        isEmpty={rows.length === 0}
        empty={filtered ? { title: 'No documents match these filters', description: 'Clear a filter to see more.' } : { title: 'No documents yet', description: 'Add one to share it with employees.' }}
      >
        <DataTable columns={columns} rows={rows} rowKey={(d) => d.id} />
      </DataState>
      {adding ? <DocumentFormDialog onClose={() => setAdding(false)} /> : null}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title="Remove this document?"
        description={
          removing
            ? `“${removing.title}” disappears from the phone app and the file is deleted. This can't be undone.`
            : undefined
        }
        confirmLabel="Remove"
        pending={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.id)}
      />
    </>
  );
}
