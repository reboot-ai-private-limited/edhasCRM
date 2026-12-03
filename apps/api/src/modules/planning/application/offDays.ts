import { monthRange } from '@/shared/time/businessTime.js';
import type { PlanLeaveDay, PlanLeaveDaysSource, PlanOffDay, PlanOffDaysSource } from '../domain/offDays.js';

/**
 * The days locked on a Monthly Plan, read from HR: the weekly off and holidays, and (2026-11-30) the days of the employee's leaves
 * still in play. HR sits on Planning's tier, so it can't be imported: the composition root binds HR's `listPlanOffDays` and
 * `listPlanLeaveDays` once both are built. Until then nothing is locked (scripts that build Planning alone, and tests that don't bind it).
 *
 * `today` is the business day (unset: every leave day locks): a leave locks today and the days after it. Days already over can't change,
 * and a leave asked for afterwards (a sick day) must not make an old plan impossible to edit.
 */
export class OffDays {
  private source: PlanOffDaysSource = async () => [];
  private leaveSource: PlanLeaveDaysSource = async () => [];

  constructor(private readonly today: () => Promise<string> = async () => '') {}

  bind(source: PlanOffDaysSource): void {
    this.source = source;
  }

  bindLeave(source: PlanLeaveDaysSource): void {
    this.leaveSource = source;
  }

  list(userId: string, from: string, to: string): Promise<PlanOffDay[]> {
    return this.source(userId, from, to);
  }

  forMonth(userId: string, planMonth: string): Promise<PlanOffDay[]> {
    const range = monthRange(planMonth);
    return this.source(userId, range.from, range.to);
  }

  async byDate(userId: string, from: string, to: string): Promise<Map<string, PlanOffDay>> {
    return new Map((await this.list(userId, from, to)).map((d) => [d.date, d]));
  }

  /** Every leave day in the range, past ones included: what the Tour Plan shows. */
  leaves(userId: string, from: string, to: string): Promise<PlanLeaveDay[]> {
    return this.leaveSource(userId, from, to);
  }

  leavesForMonth(userId: string, planMonth: string): Promise<PlanLeaveDay[]> {
    const range = monthRange(planMonth);
    return this.leaveSource(userId, range.from, range.to);
  }

  /** The leave days from today on in the range, by date: the ones a plan can't use. */
  async lockedLeaveByDate(userId: string, from: string, to: string): Promise<Map<string, PlanLeaveDay>> {
    const today = await this.today();
    const start = from > today ? from : today;
    if (start > to) return new Map();
    return new Map((await this.leaveSource(userId, start, to)).map((d) => [d.date, d]));
  }
}
