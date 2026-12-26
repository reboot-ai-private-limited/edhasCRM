'use client';

import type { DoctorSalesMonthDto } from '@edhas/contracts';
import { Pencil } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { FormDialog } from '@/components/ui/FormDialog';
import { FormField } from '@/components/ui/FormField';
import { Input, Textarea } from '@/components/ui/Input';
import { monthLabel } from '@/features/payroll/lib/payroll';
import { EmployeeName } from '@/features/people/components/EmployeePickerField';
import { DoctorSalesTable } from '@/features/reports/components/DoctorSalesTable';
import { SecondaryFiles } from '@/features/reports/components/SecondaryFiles';
import { useDoctorSalesMonth, useDoctorSalesTeam, useEditDoctorSales } from '@/features/reports/hooks/useDoctorSales';
import { useSession } from '@/lib/auth/SessionProvider';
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
  const data = query.data;
  return (
    <PreviewFrame title="Doctor-wise sales" description="Units by doctor and product, at PTS, beside approved services and gifts." query={query}>
      <div className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-text-muted">
            <EmployeeName userId={userId} /> · {month ? monthLabel(month) : ''}
          </p>
          {data?.status === 'PENDING' && me?.id !== userId ? (
            <Button variant="secondary" size="sm" onClick={() => setCorrecting(true)}>
              <Pencil aria-hidden className="size-4" />
              Correct figures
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
      {correcting && data ? <CorrectDialog data={data} onClose={() => setCorrecting(false)} /> : null}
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

function CorrectDialog({ data, onClose }: { data: DoctorSalesMonthDto; onClose: () => void }) {
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const save = useEditDoctorSales(onClose);
  const changes = data.doctors.flatMap((d) =>
    d.lines.flatMap((l) => {
      const t = typed[`${d.doctorId}|${l.product.id}`];
      return t === undefined || !/^\d{1,9}$/.test(t) || Number(t) === l.qty ? [] : [{ doctorId: d.doctorId, productId: l.product.id, qty: Number(t) }];
    }),
  );
  return (
    <FormDialog
      title="Correct doctor sales"
      description="The MR's figure stays on record beside yours."
      formId="edit-doctor-sales"
      pending={save.isPending}
      disabled={changes.length === 0 || reason.trim().length < 3}
      onClose={onClose}
      onSubmit={() => save.mutate({ userId: data.userId, month: data.month, reason: reason.trim(), lines: changes })}
    >
      <div className="space-y-4">
        <div className="max-h-[50vh] space-y-3 overflow-auto">
          {data.doctors.map((d) => (
            <div key={d.doctorId} className="space-y-1">
              <h3 className="text-[13px] font-semibold text-text">{d.name}</h3>
              {d.lines.map((l) => {
                const k = `${d.doctorId}|${l.product.id}`;
                return (
                  <label key={k} className="flex items-center justify-between gap-3 text-sm">
                    {l.product.name}
                    <Input inputMode="numeric" className="h-8 w-24 px-2 text-right" value={typed[k] ?? String(l.qty)} onChange={(e) => setTyped({ ...typed, [k]: e.target.value })} />
                  </label>
                );
              })}
            </div>
          ))}
        </div>
        <FormField label="Why are you changing it?" htmlFor="edit-doctor-reason">
          <Textarea id="edit-doctor-reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
        </FormField>
      </div>
    </FormDialog>
  );
}
