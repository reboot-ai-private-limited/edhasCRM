import type { DayKind, WorkingType } from '@edhas/contracts';

/** Field Activity's narrow view of Planning; `planning.contract` satisfies it structurally. */
export interface PlanningPort {
  /** The DCR gate (HLD 10): the day's Plan is past the manager. Which statuses count is Planning's rule, never compared here. */
  isDailyPlanApproved(userId: string, planDate: string): Promise<boolean>;
  /** The Monthly Plan for `YYYY-MM` is past the manager. No approved month, no work (decision-log 2026-10-12). */
  isMonthlyPlanApproved(userId: string, planMonth: string): Promise<boolean>;
  /** The day's working type, kind (a stay or transit day of an out-station trip; `NORMAL` when absent) and routes, for TA/DA; `null` with no Plan. */
  getDailyPlanDay(userId: string, planDate: string): Promise<{
    workingType: WorkingType;
    dayKind?: DayKind;
    routeIds: string[];
    /** Where the day starts and ends (2026-11-26); absent or null on older days, which use the route rules. */
    fromPlaceId?: string | null;
    toPlaceId?: string | null;
    /** Which end the person works at (2026-12-04): `FROM` on a day that ends back home. Absent or null: the To place. */
    workAt?: 'FROM' | 'TO' | null;
    returnDay?: boolean | null;
    doctorIds?: string[];
  } | null>;
}
