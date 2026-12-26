'use client';

import { Download } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { MonthPicker } from '@/components/ui/MonthPicker';
import { PageHeader } from '@/components/ui/PageHeader';
import { SearchableSelect } from '@/components/ui/SearchableSelect';
import { Skeleton } from '@/components/ui/Skeleton';
import { istDate } from '@/lib/dates';
import { downloadBlob } from '@/lib/download';
import { useDoctorSalesFile, useDoctorSalesReport } from '../hooks/useDoctorSales';
import { DoctorSalesTable } from './DoctorSalesTable';

/** Doctor-wise sales (2026-12-08): every sent month, a row a doctor, with what was spent on them. */
export function DoctorSalesScreen() {
  const [month, setMonth] = useState(() => istDate().slice(0, 7));
  const [hqId, setHqId] = useState('');
  const [userId, setUserId] = useState('');
  const query = useDoctorSalesReport(month);
  const file = useDoctorSalesFile();
  const all = query.data?.people ?? [];
  const hqs = [...new Map(all.filter((p) => p.hqId).map((p) => [p.hqId!, p.hqName])).entries()].map(([value, label]) => ({ value, label }));
  const people = all.filter((p) => (!hqId || p.hqId === hqId) && (!userId || p.userId === userId));
  const rows = people.flatMap((p) => p.doctors.map((d) => ({ ...d, mr: `${p.name}${p.status === 'PENDING' ? ' (waiting)' : ''}` })));
  const totals = people.reduce(
    (t, p) => ({ qty: t.qty + p.totals.qty, amountPaise: t.amountPaise + p.totals.amountPaise, servicesPaise: t.servicesPaise + p.totals.servicesPaise, giftsPaise: t.giftsPaise + p.totals.giftsPaise, costPaise: t.costPaise + p.totals.costPaise }),
    { qty: 0, amountPaise: 0, servicesPaise: 0, giftsPaise: 0, costPaise: 0 },
  );
  const download = () => file.mutate({ month, userId: userId || undefined }, { onSuccess: (blob) => downloadBlob(`EDHAS DOCTOR WISE SALES ${month}.xlsx`, blob) });

  return (
    <>
      <PageHeader
        title="Doctor-wise sales"
        description="Sales through each doctor against approved services and gifts, from the months MRs have sent."
        actions={
          <Button onClick={download} disabled={file.isPending || all.length === 0}>
            <Download aria-hidden className="size-4" />
            Download Excel
          </Button>
        }
      />
      <div className="mb-4 flex flex-wrap gap-3">
        <MonthPicker value={month} onChange={(v) => v && setMonth(v)} />
        <div className="w-56">
          <SearchableSelect aria-label="HQ" value={hqId} onValueChange={setHqId} options={[{ value: '', label: 'All HQs' }, ...hqs]} />
        </div>
        <div className="w-64">
          <SearchableSelect aria-label="Employee" value={userId} onValueChange={setUserId} options={[{ value: '', label: 'All MRs' }, ...all.map((p) => ({ value: p.userId, label: `${p.name} (${p.employeeCode})` }))]} />
        </div>
      </div>
      {query.isError ? (
        <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />
      ) : query.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : rows.length === 0 ? (
        <EmptyState title="No doctor-wise sales" description="No MR has sent this month yet." />
      ) : (
        <Card>
          <DoctorSalesTable rows={rows} totals={totals} />
        </Card>
      )}
    </>
  );
}
