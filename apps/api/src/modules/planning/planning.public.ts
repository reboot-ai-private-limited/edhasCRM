import type { DayPlaces } from '@/shared/pay/placeDay.js';
import type { TransactionContext } from '@/shared/db/transaction.port.js';
import type { DayKind, WorkAt, WorkingType } from './domain/plan.js';
import type { PlanApprovalStatus } from './domain/approvals.port.js';

export type { PlanApprovalStatus } from './domain/approvals.port.js';

/**
 * The only thing another module may import from `planning/`. Dates are calendar days
 * (`YYYY-MM-DD`), months `YYYY-MM`. Status only — a consumer that needs a Plan's routes is a
 * reason to extend this, not to reach past it.
 */
export interface PlanningPublicContract {
  /** How many daily plans from this date on use any of these Routes: what a permanent route delete would leave pointing at nothing. */
  countPlannedDaysOnRoutes(routeIds: string[], fromDate: string): Promise<number>;
  /** A leaver's Plans after their last working day still waiting for a decision (Daily after that day, Monthly of later months). */
  countLeaverPlans(userId: string, lastWorkingDay: string): Promise<number>;
  /** Rejects those, with the reason, so no manager keeps them waiting; returns how many. Safe to run again. */
  closeLeaverPlans(userId: string, lastWorkingDay: string): Promise<number>;
  /**
   * A leave of these days now counts (the manager approved it): its days from today on come off the employee's Tour Plans, trips into
   * them are cut short, and the Daily Plans of an approved month follow. Recorded as an amendment by `by`. Inside the leave decision's
   * transaction; refuses (409) when one of those Daily Plans was sent or changed by hand. Returns how many Tour Plans changed.
   */
  clearPlannedDaysForLeave(userId: string, dates: string[], by: string, ctx: TransactionContext): Promise<number>;
  /** Daily Plans from today on that list this doctor: still editable by the employee, or submitted/approved. */
  countPlansWithDoctor(doctorId: string): Promise<{ editable: number; locked: number }>;
  /**
   * Takes the doctor off the Daily Plans from today on that are still editable — one employee's (they lost the doctor) or everyone's
   * (`null`: the doctor was deactivated or deleted). Submitted and approved plans keep it. Returns how many plans changed.
   */
  releaseDoctor(doctorId: string, userId: string | null): Promise<number>;
  /**
   * The DCR gate (HLD 10, sign-off B4): may this user log field activity on this date? True once
   * the day's Plan is past the manager — `MANAGER_APPROVED` or `APPROVED`. No Plan is never
   * approved by default.
   */
  isDailyPlanApproved(userId: string, planDate: string): Promise<boolean>;
  /** True when the user's Monthly Plan for `YYYY-MM` is past the manager (`MANAGER_APPROVED` or `APPROVED`). No Plan is never approved. */
  isMonthlyPlanApproved(userId: string, planMonth: string): Promise<boolean>;
  /** `null` when there's no Plan for that day at all. */
  getDailyPlanStatus(userId: string, planDate: string): Promise<PlanApprovalStatus | null>;
  /**
   * What the day's Plan says — working type and routes — with its status, for TA/DA; `null` with no Plan.
   * Read at the DCR's approval, so a manager's amendment is already in it.
   */
  getDailyPlanDay(userId: string, planDate: string): Promise<{ status: PlanApprovalStatus; workingType: WorkingType; dayKind: DayKind; routeIds: string[]; fromPlaceId: string | null; toPlaceId: string | null; workAt: WorkAt | null; returnDay: boolean | null; workWith: string[]; doctorIds: string[]; changedFromMonthly: boolean; remarks: string | null } | null>;
  /** The user's daily plans in a date range (both ends inclusive), oldest first, each with its status, working type and Route ids. */
  /** `listDailyPlanDays` for many people at once (2026-11-27). */
  listDailyPlanDaysForUsers(userIds: string[], from: string, to: string): Promise<Array<{ userId: string; days: Array<{ date: string; status: PlanApprovalStatus; workingType: WorkingType; routeIds: string[]; workWith: string[]; doctorIds: string[]; remarks: string | null; changedFromMonthly: boolean }> }>>;
  listDailyPlanDays(userId: string, from: string, to: string): Promise<Array<{ date: string; status: PlanApprovalStatus; workingType: WorkingType; routeIds: string[]; workWith: string[]; doctorIds: string[]; remarks: string | null; changedFromMonthly: boolean; places?: DayPlaces | null }>>;
  /**
   * The doctors on this user's approved daily plans in a month up to yesterday, with the days each was planned.
   */
  listPlannedDoctors(userId: string, planMonth: string): Promise<Array<{ doctorId: string; plannedDays: number }>>;
  /** The days of this user's Monthly Plan (the Tour Plan) whatever its state, oldest first; empty with no Plan: what the Tour Plan said before any day was changed. */
  listMonthlyPlanDays(userId: string, planMonth: string): Promise<Array<{ date: string; workingType: WorkingType; dayKind: DayKind; routeIds: string[]; places?: DayPlaces | null }>>;
  /**
   * The Tour Plan for a month as an export needs it (the Tour Plan Excel): its status, every entry with work-with, remarks and return date, and the weekly offs and
   * holidays that fall in the month. `null` when the person has no Plan for that month.
   */
  readTourPlanForExport(userId: string, planMonth: string): Promise<{
    status: PlanApprovalStatus;
    entries: Array<{
      date: string;
      workingType: WorkingType;
      dayKind: DayKind;
      routeIds: string[];
      /** A day planned From → To (2026-11-26); null on older days. */
      fromPlaceId: string | null;
      toPlaceId: string | null;
      workWith: string[];
      remarks: string | null;
      returnDate: string | null;
    }>;
    offDays: Array<{ date: string; reason: 'WEEKLY_OFF' | 'HOLIDAY'; name: string | null }>;
    /** The person's leave days in the month still in play (2026-11-30). Optional so an older binding still type-checks. */
    leaveDays?: Array<{ date: string; leaveType: string | null; status: 'WAITING' | 'APPROVED' }>;
  } | null>;
  /** `null` when there's no Plan for that month at all. */
  getMonthlyPlanStatus(userId: string, planMonth: string): Promise<PlanApprovalStatus | null>;
}
