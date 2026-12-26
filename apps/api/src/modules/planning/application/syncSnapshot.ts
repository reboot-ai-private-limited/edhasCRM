import type { PlanDoctorCard, PlanningSnapshot } from '@edhas/contracts';
import type { SyncSourceDefinition } from '@/modules/sync/sync.public.js';
import { addDays, monthRange } from '@/shared/time/businessTime.js';
import type { UserDirectoryPort } from '../domain/userDirectory.port.js';
import { makePlanPeopleNamer, withPeople } from './planPeople.js';
import { makePlaceNamer } from './planPlaceNames.js';
import type { RouteDirectoryPort } from '../domain/routeDirectory.port.js';
import type { OffDays } from './offDays.js';
import type { PlanDeadlines } from './planDeadlines.js';
import type { ListDailyPlansUseCase } from './usecases/listDailyPlans.usecase.js';
import type { ListMonthlyPlansUseCase } from './usecases/listMonthlyPlans.usecase.js';

export const PLANNING_SYNC_SOURCE = 'planning';

/** How far back and ahead the phone keeps Daily Plans, in days. */
const DAYS_BACK = 7;
const DAYS_AHEAD = 30;

const nextMonth = (month: string): string => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};

/**
 * What the MR's phone caches of Planning (LLD sync.md, Pull): their own Daily Plans from a week back to a
 * month ahead and this month's and next month's Monthly Plans, each with its approval status — the phone
 * needs the status to gate the day's calls client-side (a UX gate; the server's check is the real one). Saving
 * and submitting a Plan need a connection and aren't synced. Left out: revision counters' internals, the
 * resubmit counter and timestamps that only churn.
 */
export function makePlanningSource(deps: { deadlines: PlanDeadlines; daily: ListDailyPlansUseCase; monthly: ListMonthlyPlansUseCase; offDays: OffDays; users: UserDirectoryPort; planDoctors?: (userId: string, doctorIds: string[]) => Promise<PlanDoctorCard[] | null>; windows?: (userId: string, planMonth: string) => Promise<{ submitDeadline: Date; lateSubmitAllowedUntil: Date | null }>; places?: RouteDirectoryPort }): SyncSourceDefinition {
  return {
    name: PLANNING_SYNC_SOURCE,
    async snapshot(userId): Promise<PlanningSnapshot> {
      const today = await deps.deadlines.today();
      const month = today.slice(0, 7);
      const [daily, monthly, planOffDays, planLeaveDays, windows] = await Promise.all([
        deps.daily.execute(userId, addDays(today, -DAYS_BACK), addDays(today, DAYS_AHEAD)),
        deps.monthly.execute(userId, month, nextMonth(month)),
        deps.offDays.list(userId, `${month}-01`, monthRange(nextMonth(month)).to),
        deps.offDays.leaves(userId, `${month}-01`, monthRange(nextMonth(month)).to),
        deps.windows ? Promise.all([month, nextMonth(month)].map(async (m) => ({ planMonth: m, ...(await deps.windows!(userId, m)) }))) : Promise.resolve(null),
      ]);
      // A manager's doctors on today's plan with what Dr Call needs (2026-12-01): null for an MR, whose are all their own.
      const todays = daily.find((p) => p.planDate === today);
      const planDoctors = deps.planDoctors ? await deps.planDoctors(userId, [...new Set((todays?.doctors ?? []).map((d) => d.doctorId))]) : null;
      const days = [...daily, ...monthly.flatMap((p) => p.entries)];
      const [peopleOf, placesOf] = await Promise.all([makePlanPeopleNamer(deps.users, days), deps.places ? makePlaceNamer(deps.places, days) : null]);
      // Each day's From / To names (2026-11-30), so the phone can say "Siliguri" for a place outside its own HQ's cached ones.
      const placeNames = (day: { fromPlaceId?: string | null | undefined; toPlaceId?: string | null | undefined }) => (placesOf ? placesOf(day) : {});
      return {
        today,
        ...(planDoctors ? { planDoctors } : {}),
        ...(windows ? { monthWindows: windows.map((w) => ({ planMonth: w.planMonth, submitDeadline: w.submitDeadline.toISOString(), lateSubmitAllowedUntil: w.lateSubmitAllowedUntil?.toISOString() ?? null })) } : {}),
        dailyPlans: daily.map((p) => ({
          id: p.id,
          planDate: p.planDate,
          workingType: p.workingType,
          dayKind: p.dayKind,
          workWith: p.workWith,
          workWithPeople: peopleOf(p.workWith),
          routeIds: p.routeIds,
          fromPlaceId: p.fromPlaceId ?? null,
          toPlaceId: p.toPlaceId ?? null,
          workAt: p.workAt ?? null,
          returnDay: p.returnDay ?? null,
          ...placeNames(p),
          doctors: p.doctors,
          remarks: p.remarks,
          revision: p.revision,
          status: p.status,
          approvalRequestId: p.approval?.requestId ?? null,
          submitDeadline: p.submitDeadline.toISOString(),
        })),
        monthlyPlans: monthly.map((p) => ({
          id: p.id,
          planMonth: p.planMonth,
          entries: p.entries.map((e) => ({ ...withPeople(e, peopleOf), ...placeNames(e) })),
          lockedDays: p.lockedDays,
          // Approved at some point: a reopened or re-sent month still lets the days already approved be worked (decision-log 2026-11-19).
          wasApproved: p.approvedEntries !== undefined,
          revision: p.revision,
          status: p.status,
          approvalRequestId: p.approval?.requestId ?? null,
          submitDeadline: p.submitDeadline.toISOString(),
        })),
        planOffDays,
        planLeaveDays,
      };
    },
  };
}
