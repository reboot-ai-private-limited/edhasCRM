import { AppError } from '@/shared/errors/AppError.js';
import { addDays } from '@/shared/time/businessTime.js';
import type { MonthlyPlanEntry } from './monthlyPlan.entity.js';

/** A day the employee can't plan work on: their weekly off, or a holiday of their main HQ (HR decides which). */
export interface PlanOffDay {
  date: string;
  reason: 'WEEKLY_OFF' | 'HOLIDAY';
  /** The holiday's name; `null` for a weekly off. */
  name: string | null;
}

/** Planning's narrow view of HR's `listPlanOffDays`, handed in by the composition root once HR is built. */
export type PlanOffDaysSource = (userId: string, from: string, to: string) => Promise<PlanOffDay[]>;

export const dayLabel = (date: string): string =>
  new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(`${date}T00:00:00Z`));

/** "Sun, 4 Oct is the weekly off" / "Fri, 2 Oct is a holiday (Gandhi Jayanti)". */
export const offDayText = (day: PlanOffDay): string =>
  day.reason === 'HOLIDAY' ? `${dayLabel(day.date)} is a holiday (${day.name})` : `${dayLabel(day.date)} is the weekly off`;

/** The refusal for a planned day on an off day: the day itself, or one a trip runs over. */
export function offDayError(day: PlanOffDay, field: string, onTrip: boolean): AppError {
  return onTrip
    ? AppError.badRequest(`The trip runs over ${offDayText(day)}, which can’t be planned. Change the trip’s dates.`, { field, date: day.date, reason: day.reason })
    : AppError.badRequest(`${offDayText(day)}, so it can’t be planned.`, { field, date: day.date, reason: day.reason });
}

/** The last day a set of entries reaches: the month's last day, or later when a trip comes back next month. */
export const lastDayOf = (entries: readonly MonthlyPlanEntry[], monthEnd: string): string =>
  entries.reduce((last, e) => (e.returnDate && e.returnDate > last ? e.returnDate : last), monthEnd);

/**
 * Refuses the first planned day that is an off day (`entries.N.planDate`), including the day a trip sets out on. A trip may run over off days and come back
 * on one (decision-log 2026-11-19): they are not written as trip days. Stay and transit rows are skipped: they are rebuilt from a trip. `N` is the entry's
 * index in the list given, so the error points at the row the employee sent.
 */
export function assertNoOffDays(entries: readonly MonthlyPlanEntry[], off: ReadonlyMap<string, PlanOffDay>): void {
  entries.forEach((e, i) => {
    if (e.dayKind !== 'NORMAL') return;
    const own = off.get(e.planDate);
    if (own) throw offDayError(own, `entries.${i}.planDate`, false);
  });
}

/**
 * A day taken by one of the employee's leaves still in play (2026-11-30): locked on the Tour Plan like a holiday. `WAITING` is still
 * with the manager; `APPROVED` is manager-approved or fully approved. A rejected or withdrawn leave frees its days again.
 */
export interface PlanLeaveDay {
  date: string;
  leaveId: string;
  leaveType: string | null;
  status: 'WAITING' | 'APPROVED';
}

/** Planning's narrow view of HR's `listPlanLeaveDays`, handed in by the composition root once HR is built. */
export type PlanLeaveDaysSource = (userId: string, from: string, to: string) => Promise<PlanLeaveDay[]>;

/** "Casual Leave, waiting for approval" — empty when there is nothing to add. */
const leaveDetail = (day: PlanLeaveDay): string => [day.leaveType, day.status === 'WAITING' ? 'waiting for approval' : null].filter(Boolean).join(', ');

/** "Mon, 8 Dec is your leave (Casual Leave, waiting for approval)". */
export const leaveDayText = (day: PlanLeaveDay): string => `${dayLabel(day.date)} is your leave${leaveDetail(day) ? ` (${leaveDetail(day)})` : ''}`;

/** The refusal for a planned day on a leave day: the day itself, or one a trip runs over. */
export function leaveDayError(day: PlanLeaveDay, field: string, onTrip: boolean): AppError {
  const details = { field, date: day.date, reason: 'LEAVE', leaveId: day.leaveId };
  return onTrip
    ? AppError.badRequest(`The trip runs over your leave on ${dayLabel(day.date)}${leaveDetail(day) ? ` (${leaveDetail(day)})` : ''}. Change the trip’s dates.`, details)
    : AppError.badRequest(`${leaveDayText(day)}, so it can’t be planned.`, details);
}

/**
 * Refuses the first planned day that falls on a leave day (`leave`, already narrowed to the days that are locked). Unlike an off day,
 * a trip can't run over a leave (someone on leave is not out on a trip): its days up to the return are checked too. A stay or transit
 * row on a leave day is refused as the trip's.
 */
export function assertNoLeaveDays(entries: readonly MonthlyPlanEntry[], leave: ReadonlyMap<string, PlanLeaveDay>): void {
  if (leave.size === 0) return;
  entries.forEach((e, i) => {
    const own = leave.get(e.planDate);
    if (own) throw leaveDayError(own, `entries.${i}.planDate`, e.dayKind !== 'NORMAL');
    if (e.dayKind !== 'NORMAL' || !e.returnDate) return;
    for (let d = addDays(e.planDate, 1); d <= e.returnDate; d = addDays(d, 1)) {
      const onTrip = leave.get(d);
      if (onTrip) throw leaveDayError(onTrip, `entries.${i}.returnDate`, true);
    }
  });
}
