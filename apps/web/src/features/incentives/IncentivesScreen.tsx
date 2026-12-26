'use client';

import type { IncentiveDto, IncentiveEligibleDto } from '@edhas/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DataState } from '@/components/ui/DataState';
import { DataTable } from '@/components/ui/DataTable';
import { PageHeader } from '@/components/ui/PageHeader';
import { Skeleton } from '@/components/ui/Skeleton';
import { SearchableSelect } from '@/components/ui/SearchableSelect';
import { Select } from '@/components/ui/Select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { incentivesApi } from '@/lib/api/endpoints/incentives';
import { toErrorState } from '@/lib/api/toErrorState';
import { useSession } from '@/lib/auth/SessionProvider';
import { istDate } from '@/lib/dates';
import { financialYearOf } from '@/lib/financial-year';
import { formatDate, formatMoney } from '@/lib/format';
import { authedQueryOptions } from '@/lib/query/factory';
import { keys, staleTime } from '@/lib/query/keys';
import { useApiMutation } from '@/lib/query/mutation';
import { useFinancialYear, useIsReadOnly } from '@/lib/useFinancialYear';
import { downloadXlsx } from '@/lib/xlsx';
import { ApproveDialog, CutsDialog, PayDialog, RejectDialog } from './dialogs';
import { historyHeader, historyRows, periodLabel } from './lib';
import { SlabsTab } from './SlabsTab';

export function IncentivesScreen() {
  const { year } = useFinancialYear();
  const readOnly = useIsReadOnly();
  const { user } = useSession();
  const fy = year ?? financialYearOf(istDate());
  const months = { fromMonth: `${fy}-04`, toMonth: `${fy + 1}-03` };
  const [tab, setTab] = useState('due');

  return (
    <>
      <PageHeader title="Incentives" description="Sales incentive for targets achieved in this financial year" />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="due">To approve</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
          <TabsTrigger value="slabs">Slabs</TabsTrigger>
        </TabsList>
        <TabsContent value="due" className="pt-4">
          <DueTab months={months} readOnly={readOnly} />
        </TabsContent>
        <TabsContent value="history" className="pt-4">
          <HistoryTab months={months} readOnly={readOnly} mayPay={user?.role === 'ADMIN' || user?.role === 'ACCOUNTANT'} />
        </TabsContent>
        <TabsContent value="slabs" className="pt-4">
          <SlabsTab readOnly={readOnly || user?.role === 'ACCOUNTANT'} />
        </TabsContent>
      </Tabs>
    </>
  );
}

type Months = { fromMonth: string; toMonth: string };
const keyOf = (r: { userId: string; fromMonth: string; toMonth: string }) => `${r.userId}|${r.fromMonth}|${r.toMonth}`;
const STATE = { READY: ['success', 'Ready'], IN_PROGRESS: ['neutral', 'In progress'], WAITING_SALES: ['warning', 'Waiting for sales approval'] } as const;

function DueTab({ months, readOnly }: { months: Months; readOnly: boolean }) {
  const query = useQuery(authedQueryOptions({ queryKey: keys.incentives.eligible(), fetch: (token, signal) => incentivesApi.eligible(token, months, signal), staleTime: staleTime.live }));
  const rows = query.data ?? [];
  const [picked, setPicked] = useState<string[]>([]);
  const [approving, setApproving] = useState<IncentiveEligibleDto[] | null>(null);
  const [rejecting, setRejecting] = useState<IncentiveEligibleDto | null>(null);
  const chosen = rows.filter((r) => r.state === 'READY' && picked.includes(keyOf(r)));

  return (
    <>
      {chosen.length > 0 ? (
        <div className="mb-3 flex items-center gap-3">
          <Button onClick={() => setApproving(chosen)}>Approve {chosen.length} selected</Button>
          <span className="text-sm text-text-muted">{formatMoney(chosen.reduce((n, r) => n + r.amountPaise, 0))}</span>
        </div>
      ) : null}
      <Card flat>
        <DataState isLoading={query.isLoading} error={query.error ? toErrorState(query.error, () => void query.refetch()) : null} isEmpty={rows.length === 0} empty={{ title: 'No incentive available to approve', description: 'Set slabs for the pay grades; people who reach their target are listed here.' }}>
          <DataTable
            rows={rows}
            rowKey={keyOf}
            columns={[
              {
                key: 'pick',
                header: '',
                render: (r) =>
                  !readOnly && r.state === 'READY' ? <input type="checkbox" aria-label={`Select ${r.userName}, ${periodLabel(r)}`} checked={picked.includes(keyOf(r))} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, keyOf(r)] : p.filter((k) => k !== keyOf(r))))} /> : null,
              },
              { key: 'name', header: 'Employee', render: (r) => <span className="font-medium">{r.userName}{r.gradeName ? <span className="block text-xs font-normal text-text-muted">{r.gradeName}</span> : null}</span> },
              { key: 'period', header: 'Period', render: periodLabel },
              { key: 'target', header: 'Target', numeric: true, render: (r) => formatMoney(r.targetPaise) },
              { key: 'achieved', header: 'Achieved', numeric: true, render: (r) => `${formatMoney(r.achievedPaise)} (${r.percent}%)` },
              { key: 'rate', header: 'Slab', render: (r) => `${r.slabFromPercent}%+ → ${r.ratePercent}%` },
              { key: 'amount', header: 'Incentive', numeric: true, render: (r) => formatMoney(r.amountPaise) },
              { key: 'state', header: 'Status', render: (r) => <Badge tone={STATE[r.state][0]}>{STATE[r.state][1]}</Badge> },
              {
                key: 'actions',
                header: '',
                render: (r) =>
                  readOnly || r.state !== 'READY' ? null : (
                    <div className="flex justify-end gap-2">
                      <Button size="sm" onClick={() => setApproving([r])}>Approve</Button>
                      <Button size="sm" variant="secondary" onClick={() => setRejecting(r)}>Reject</Button>
                    </div>
                  ),
              },
            ]}
          />
        </DataState>
      </Card>
      {approving ? <ApproveDialog rows={approving} onClose={() => { setApproving(null); setPicked([]); }} /> : null}
      {rejecting ? <RejectDialog row={rejecting} onClose={() => setRejecting(null)} /> : null}
    </>
  );
}

const STATUS = { APPROVED: ['warning', 'Approved, not paid'], PAID: ['success', 'Paid'], REJECTED: ['danger', 'Rejected'] } as const;

function HistoryTab({ months, readOnly, mayPay }: { months: Months; readOnly: boolean; mayPay: boolean }) {
  const query = useQuery(authedQueryOptions({ queryKey: keys.incentives.records(), fetch: (token, signal) => incentivesApi.records(token, months, signal), staleTime: staleTime.live }));
  const [employee, setEmployee] = useState('all');
  const [status, setStatus] = useState('all');
  const [period, setPeriod] = useState('all');
  const [cuts, setCuts] = useState<IncentiveDto | null>(null);
  const [paying, setPaying] = useState<IncentiveDto | null>(null);
  const [cancelling, setCancelling] = useState<IncentiveDto | null>(null);
  const cancel = useApiMutation<string, null>({ call: incentivesApi.cancel, invalidates: [keys.incentives.all()], successMessage: 'Cancelled.', onSuccess: () => setCancelling(null) });
  const all = query.data ?? [];
  const rows = all.filter((r) => (employee === 'all' || r.userId === employee) && (status === 'all' || r.status === status) && (period === 'all' || periodLabel(r) === period));
  const total = (s: IncentiveDto['status']) => rows.filter((r) => r.status === s).reduce((n, r) => n + r.amountPaise, 0);
  const people = [...new Map(all.map((r) => [r.userId, r.userName]))].map(([value, label]) => ({ value, label }));

  return (
    <>
      {query.isLoading ? (
        <div className="mb-3 flex flex-wrap gap-3" aria-hidden>
          <Skeleton className="h-10 w-56" />
          <Skeleton className="h-10 w-52" />
          <Skeleton className="h-10 w-48" />
        </div>
      ) : (
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="w-56">
          <SearchableSelect aria-label="Employee" value={employee} onValueChange={setEmployee} options={[{ value: 'all', label: 'All employees' }, ...people]} />
        </div>
        <div className="w-52">
          <Select aria-label="Period" value={period} onValueChange={setPeriod} options={[{ value: 'all', label: 'All periods' }, ...[...new Set(all.map(periodLabel))].map((p) => ({ value: p, label: p }))]} />
        </div>
        <div className="w-48">
          <Select aria-label="Status" value={status} onValueChange={setStatus} options={[{ value: 'all', label: 'All statuses' }, ...Object.entries(STATUS).map(([value, [, label]]) => ({ value, label }))]} />
        </div>
        <span className="text-sm text-text-muted">Paid {formatMoney(total('PAID'))} · Waiting {formatMoney(total('APPROVED'))}</span>
        <Button variant="secondary" className="ml-auto" disabled={rows.length === 0} onClick={() => void downloadXlsx(`incentives-${months.fromMonth.slice(0, 4)}`, 'Incentives', historyHeader, historyRows(rows))}>
          Download Excel
        </Button>
      </div>
      )}
      <Card flat>
        <DataState isLoading={query.isLoading} error={query.error ? toErrorState(query.error, () => void query.refetch()) : null} isEmpty={rows.length === 0} empty={{ title: all.length > 0 ? 'No incentives match these filters' : 'No incentive available yet', description: all.length > 0 ? 'Clear a filter to see more.' : 'Approved, paid and rejected incentives of this financial year appear here.' }}>
          <DataTable
            rows={rows}
            rowKey={(r) => r.id}
            columns={[
              { key: 'name', header: 'Employee', render: (r) => <span className="font-medium">{r.userName}</span> },
              { key: 'period', header: 'Period', render: periodLabel },
              { key: 'achieved', header: 'Achieved', numeric: true, render: (r) => <span>{formatMoney(r.achievedPaise)} ({r.percent}%){r.achievedNowPaise !== null ? <span className="block text-xs text-warning-fg">Now {formatMoney(r.achievedNowPaise)}: sales changed</span> : null}</span> },
              { key: 'amount', header: 'Incentive', numeric: true, render: (r) => <span>{formatMoney(r.amountPaise)}<span className="block text-xs text-text-muted">{r.ratePercent}%</span></span> },
              { key: 'net', header: 'Net to employee', numeric: true, render: (r) => (r.status === 'REJECTED' ? '—' : formatMoney(r.netPaise)) },
              { key: 'how', header: 'Payment', render: (r) => (r.status === 'REJECTED' ? (r.rejectReason ?? '—') : r.paidOn ? `${formatDate(r.paidOn)} · ${r.payMode}${r.reference ? ` · ${r.reference}` : ''}` : r.salaryMonth ? `With ${r.salaryMonth} salary` : 'Separately') },
              { key: 'status', header: 'Status', render: (r) => <Badge tone={STATUS[r.status][0]}>{STATUS[r.status][1]}</Badge> },
              {
                key: 'actions',
                header: '',
                render: (r) =>
                  readOnly || r.status === 'PAID' ? null : (
                    <div className="flex justify-end gap-2">
                      {r.status === 'APPROVED' && r.payVia === 'SEPARATE' && mayPay ? <Button size="sm" onClick={() => setPaying(r)}>Mark paid</Button> : null}
                      {r.status === 'APPROVED' ? <Button size="sm" variant="secondary" onClick={() => setCuts(r)}>Cuts</Button> : null}
                      <Button size="sm" variant="secondary" onClick={() => setCancelling(r)}>{r.status === 'REJECTED' ? 'Undo' : 'Cancel'}</Button>
                    </div>
                  ),
              },
            ]}
          />
        </DataState>
      </Card>
      {cuts ? <CutsDialog incentive={cuts} onClose={() => setCuts(null)} /> : null}
      {paying ? <PayDialog incentive={paying} onClose={() => setPaying(null)} /> : null}
      <ConfirmDialog
        open={cancelling !== null}
        onOpenChange={(open) => !open && setCancelling(null)}
        title={cancelling?.status === 'REJECTED' ? 'Undo this rejection?' : 'Cancel this approval?'}
        description={cancelling ? `${cancelling.userName}, ${periodLabel(cancelling)}. It will be listed under To approve again.` : ''}
        confirmLabel="Yes"
        pending={cancel.isPending}
        onConfirm={() => cancelling && cancel.mutate(cancelling.id)}
      />
    </>
  );
}
