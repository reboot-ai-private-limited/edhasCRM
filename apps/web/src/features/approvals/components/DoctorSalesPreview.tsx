'use client';

import { Pencil, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { monthLabel } from '@/features/payroll/lib/payroll';
import { EmployeeName } from '@/features/people/components/EmployeePickerField';
import { DoctorSalesTable } from '@/features/reports/components/DoctorSalesTable';
import { SecondaryFiles } from '@/features/reports/components/SecondaryFiles';
import { useDeleteDoctorSalesMonth, useDoctorSalesMonth, useDoctorSalesTeam } from '@/features/reports/hooks/useDoctorSales';
import { useSession } from '@/lib/auth/SessionProvider';
import { DoctorSalesCorrectDialog } from './DoctorSalesCorrectDialog';
import { PreviewFrame } from './PreviewFrame';

/** A `DOCTOR_SALES` request: an MR's month (`userId:month`), or a manager's team report (`…:team`). */
export function DoctorSalesPreview({ recordId }: { recordId: string }) {
  const [userId = '', month = '', team] = recordId.split(':');
  return team ? <TeamPreview userId={userId} month={month} /> : <MonthPreview userId={userId} month={month} />;
}

function MonthPreview({ userId, month }: { userId: string; month: string }) {
  const query = useDoctorSalesMonth(userId, month);
  const { user: me } = useSession();
  const [correcting, setCorrecting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const router = useRouter();
  const data = query.data;
  const sent = !!data && data.status !== 'NOT_ENTERED';
  // Admin only, on the web: while the month waits or after it is approved. The request goes with the month, so back to the queue.
  const remove = useDeleteDoctorSalesMonth(() => {
    setDeleting(false);
    router.push('/approvals?kind=DOCTOR_SALES');
  });
  const lineCount = data?.doctors.reduce((n, d) => n + d.lines.length, 0) ?? 0;
  return (
    <PreviewFrame title="Doctor-wise sales" description="Units by doctor and product, at PTS, beside approved services and gifts." query={query}>
      <div className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-text-muted">
            <EmployeeName userId={userId} /> · {month ? monthLabel(month) : ''}
          </p>
          {me?.role === 'ADMIN' && (data?.status === 'PENDING' || data?.status === 'APPROVED') ? (
            <Button variant="secondary" size="sm" onClick={() => setCorrecting(true)}>
              <Pencil aria-hidden className="size-4" />
              Correct figures
            </Button>
          ) : null}
          {me?.role === 'ADMIN' && sent ? (
            <Button variant="danger" size="sm" onClick={() => setDeleting(true)}>
              <Trash2 aria-hidden className="size-4" />
              Delete month
            </Button>
          ) : null}
        </div>
        {data ? (
          <>
            <DoctorSalesTable rows={data.doctors} totals={data.totals} />
            <SecondaryFiles files={data.attachments as never} userId={userId} month={month} isSelf={false} canEdit={false} />
          </>
        ) : null}
      </div>
      {correcting && data ? <DoctorSalesCorrectDialog userId={userId} month={month} onClose={() => setCorrecting(false)} /> : null}
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete ${month ? monthLabel(month) : 'this month'}'s doctor-wise sales?`}
        description={`This removes ${lineCount} line${lineCount === 1 ? '' : 's'} across ${data?.doctors.length ?? 0} doctor${data?.doctors.length === 1 ? '' : 's'}, the attached files and this approval request. The employee can enter and send the month again. Secondary sales are not affected. It cannot be undone.`}
        confirmLabel="Delete month"
        pending={remove.isPending}
        onConfirm={() => remove.mutate({ userId, month })}
      />
    </PreviewFrame>
  );
}

function TeamPreview({ userId, month }: { userId: string; month: string }) {
  const query = useDoctorSalesTeam(userId, month);
  const data = query.data;
  return (
    <PreviewFrame title="Team doctor-wise sales" description="The approved MR reports below this manager, added up." query={query}>
      <div className="space-y-4 p-5">
        <p className="text-sm text-text-muted">
          <EmployeeName userId={userId} /> · {month ? monthLabel(month) : ''}
          {data ? ` · ${data.approvedMrCount} of ${data.mrCount} MR reports approved` : ''}
        </p>
        {data?.outOfDate ? <p role="status" className="text-sm text-warning-fg">An MR report changed after this was sent, so the figures may be out of date.</p> : null}
        {data ? <DoctorSalesTable rows={data.doctors} totals={data.totals} /> : null}
      </div>
    </PreviewFrame>
  );
}
