import type { TransactionContext } from '@/shared/db/transaction.port.js';
import { AppError } from '@/shared/errors/AppError.js';

/** Planning's `clearPlannedDaysForLeave`, bound by the composition root. */
export type PlanDaysClearer = (userId: string, dates: string[], by: string, ctx: TransactionContext) => Promise<number>;

/** The first of these days already worked on, and how: a Daily Plan that was sent, or a daily report. `null` when none is. */
export type WorkedDayCheck = (userId: string, dates: string[]) => Promise<{ date: string; how: 'DAILY_PLAN_SENT' | 'REPORTED' } | null>;

const dayLabel = (date: string): string =>
  new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(`${date}T00:00:00Z`));

/**
 * Leave and the Tour Plan (2026-11-30). Planning sits on HR's tier, so both questions come through the composition root:
 * - asking for leave is refused over a day the employee already sent a Daily Plan for, or reported work on;
 * - once a leave counts (the manager approved it), its days after today come off the Tour Plan.
 * Unbound (scripts and tests that build HR alone): no day is worked, and nothing is cleared.
 */
export class LeavePlanLink {
  private clearer: PlanDaysClearer = async () => 0;
  private worked: WorkedDayCheck = async () => null;

  bind(clearer: PlanDaysClearer, worked: WorkedDayCheck): void {
    this.clearer = clearer;
    this.worked = worked;
  }

  clear(userId: string, dates: string[], by: string, ctx: TransactionContext): Promise<number> {
    return this.clearer(userId, dates, by, ctx);
  }

  async assertNotWorked(userId: string, dates: string[]): Promise<void> {
    if (dates.length === 0) return;
    const hit = await this.worked(userId, dates);
    if (!hit) return;
    throw AppError.conflict(
      hit.how === 'REPORTED'
        ? `You reported work on ${dayLabel(hit.date)}, so it can’t be leave.`
        : `You already sent a daily plan for ${dayLabel(hit.date)}. Withdraw it first.`,
      { field: 'startDate', date: hit.date, reason: hit.how },
    );
  }
}
