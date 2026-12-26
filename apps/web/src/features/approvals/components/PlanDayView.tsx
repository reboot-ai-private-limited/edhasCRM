'use client';

import type { PlanDayDto, PlannedDoctorDto } from '@edhas/contracts';
import { Badge } from '@/components/ui/Badge';
import { useDoctor } from '@/features/field-master-data/hooks/useDoctors';
import { WorkWithName } from '@/features/people/components/EmployeePickerField';
import { usePlaceDirectory } from '@/features/territory/hooks/usePlaces';
import { useTerritoryDirectory } from '@/features/territory/hooks/useTerritoryDirectory';
import { planDayLabel } from '../lib/plans';
import { DAY_KIND_LABEL, WORKING_TYPE_LABEL } from '../lib/review';

function DoctorName({ doctorId }: { doctorId: string }) {
  const { data } = useDoctor(doctorId);
  return <>{data?.name ?? 'Doctor'}</>;
}

/** One planned day: what it is for, the routes, who they work with, the doctors to call, and any remarks. */
export function PlanDayView({ day }: { day: PlanDayDto & { doctors?: PlannedDoctorDto[]; returnDate?: string | null } }) {
  const directory = useTerritoryDirectory();
  const places = usePlaceDirectory();
  return (
    <div className="space-y-2 text-sm">
      <Badge tone={day.workingType === 'FIELD_WORK' ? 'accent' : 'neutral'}>
        {WORKING_TYPE_LABEL[day.workingType]}
      </Badge>
      {day.dayKind !== 'NORMAL' ? <Badge tone="neutral">{DAY_KIND_LABEL[day.dayKind]}</Badge> : null}
      {day.dayKind === 'NORMAL' && day.returnDate ? <Badge tone="neutral">Trip starts · back {planDayLabel(day.returnDate)}</Badge> : null}
      {day.fromPlaceId && day.toPlaceId ? (
        day.fromPlaceId === day.toPlaceId ? (
          <p>
            <span className="text-text-subtle">At: </span>
            {places.labelOf(day.toPlaceId)}
          </p>
        ) : (
          <div>
            <p>
              <span className="text-text-subtle">From → To: </span>
              <span className={day.workAt === 'FROM' ? 'font-semibold text-accent' : undefined}>{places.labelOf(day.fromPlaceId)}</span>
              {' → '}
              <span className={day.workAt === 'FROM' ? undefined : 'font-semibold text-accent'}>{places.labelOf(day.toPlaceId)}</span>
            </p>
            <p className="text-accent">Working at {places.labelOf(day.workAt === 'FROM' ? day.fromPlaceId : day.toPlaceId)}</p>
          </div>
        )
      ) : null}
      {day.returnDay != null ? <Badge tone={day.returnDay ? 'accent' : 'neutral'}>{day.returnDay ? 'Return day' : 'Not a return'}</Badge> : null}
      {day.routeIds.length > 0 && !(day.fromPlaceId && day.toPlaceId) ? (
        <p>
          <span className="text-text-subtle">Routes: </span>
          {day.routeIds.map((id) => directory.routeName(id)).join('; ')}
        </p>
      ) : null}
      {day.workWith.length > 0 ? (
        <p>
          <span className="text-text-subtle">Works with: </span>
          {day.workWith.map((id, i) => (
            <span key={id}>
              {i > 0 ? ', ' : ''}
              <WorkWithName userId={id} label={day.workWithPeople?.find((p) => p.id === id)?.label} />
            </span>
          ))}
        </p>
      ) : null}
      {day.doctors && day.doctors.length > 0 ? (
        <div>
          <p>
            <span className="text-text-subtle">Doctors to call: </span>
            {day.doctors.length}
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {day.doctors.map((d) => (
              <li key={d.doctorId}>
                <DoctorName doctorId={d.doctorId} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {day.remarks ? (
        <p className="rounded-md bg-surface-subtle px-3 py-2 text-text-muted">“{day.remarks}”</p>
      ) : null}
    </div>
  );
}
