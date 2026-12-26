import type { TransactionContext } from '@/shared/db/transaction.port.js';
import { AppError } from '@/shared/errors/AppError.js';
import { addDays, monthRange } from '@/shared/time/businessTime.js';
import type { ApprovalsPort } from '../domain/approvals.port.js';
import type { DailyPlanRepositoryPort } from '../domain/dailyPlan.repository.port.js';
import type { MonthlyPlan, MonthlyPlanEntry } from '../domain/monthlyPlan.entity.js';
import type { MonthlyPlanRepositoryPort } from '../domain/monthlyPlan.repository.port.js';
import { lastDayOf } from '../domain/offDays.js';
import { carriedInto, expandTrips, shiftMonth } from '../domain/tripExpansion.js';
import { applyDailySync, changedDays, planDailySync } from './approvedMonthEdit.js';
import type { OffDays } from './offDays.js';

const fingerprint = (entries: MonthlyPlanEntry[]): string =>
  JSON.stringify(entries.map((e) => [e.planDate, e.dayKind, e.returnDate, e.workingType, [...e.routeIds].sort(), e.fromPlaceId ?? null, e.toPlaceId ?? null, e.workAt ?? null, e.returnDay ?? null, e.remarks]));

/** A trip that runs into a leave day comes back the day before it; one that would then come back on the day it sets out is a one-day visit. */
function cutTrip(e: MonthlyPlanEntry, leave: ReadonlySet<string>): MonthlyPlanEntry {
  if (!e.returnDate) return e;
  for (let d = addDays(e.planDate, 1); d <= e.returnDate; d = addDays(d, 1)) {
    if (!leave.has(d)) continue;
    const back = addDays(d, -1);
    return { ...e, returnDate: back > e.planDate ? back : null };
  }
  return e;
}

/**
 * When a leave starts counting (the manager approves it, 2026-11-30), its days from today on come off the employee's Tour Plans:
 * a day planned on leave is removed, and a trip that runs into one is cut short to come back the day before. The plans are rebuilt
 * month by month in date order (from the month before the leave, whose trip may run into it, to the month after, which a cut trip
 * may no longer reach), and only those that change are written: as an amendment by whoever approved the leave, so the employee and
 * their manager see what was taken out and why. On an approved month the Daily Plans made from it follow, as with an Admin's edit.
 *
 * Days already over are left as they are, and so is a trip's stay or return day today unless today is on leave. Runs inside the leave decision's transaction: if a Daily Plan of those days was sent or changed by hand, the decision fails
 * with the reason, and nothing is half-written.
 */
export class LeavePlanClearer {
  constructor(
    private readonly monthly: MonthlyPlanRepositoryPort,
    private readonly daily: DailyPlanRepositoryPort,
    private readonly approvals: ApprovalsPort,
    private readonly offDays: OffDays,
    private readonly today: () => Promise<string>,
    private readonly now: () => Date,
  ) {}

  /** Returns how many Monthly Plans changed. */
  async clear(userId: string, leaveDates: string[], by: string, ctx: TransactionContext): Promise<number> {
    const today = await this.today();
    const leave = new Set(leaveDates.filter((d) => d >= today));
    if (leave.size === 0) return 0;
    const sorted = [...leave].sort();
    const firstMonth = shiftMonth(sorted[0]!.slice(0, 7), -1);
    const lastMonth = shiftMonth(sorted[sorted.length - 1]!.slice(0, 7), 1);

    let changed = 0;
    let earlier = (await this.monthly.findByUserAndMonth(userId, shiftMonth(firstMonth, -1)))?.entries ?? [];
    for (let month = firstMonth; month <= lastMonth; month = shiftMonth(month, 1)) {
      const plan = await this.monthly.findByUserAndMonth(userId, month);
      if (!plan) {
        earlier = [];
        continue;
      }
      const rebuilt = await this.rebuild(plan, earlier, leave, today);
      earlier = rebuilt;
      if (fingerprint(plan.entries) === fingerprint(rebuilt)) continue;
      await this.write(plan, rebuilt, by, ctx);
      changed++;
    }
    return changed;
  }

  private async rebuild(plan: MonthlyPlan, earlier: MonthlyPlanEntry[], leave: ReadonlySet<string>, today: string): Promise<MonthlyPlanEntry[]> {
    const typed = plan.entries.filter((e) => e.dayKind === 'NORMAL' && !leave.has(e.planDate)).map((e) => cutTrip(e, leave));
    const range = monthRange(plan.planMonth);
    const skip = new Set((await this.offDays.list(plan.userId, range.from, lastDayOf(typed, range.to))).map((d) => d.date));
    const { entries } = expandTrips(plan.planMonth, typed, carriedInto(plan.planMonth, earlier, skip), skip);
    // A stay or transit day up to today stays as it was: only the days ahead change.
    const kept = plan.entries.filter((e) => e.dayKind !== 'NORMAL' && e.planDate <= today && !leave.has(e.planDate));
    return [...entries.filter((e) => e.dayKind === 'NORMAL' || e.planDate > today), ...kept].sort((a, b) => a.planDate.localeCompare(b.planDate));
  }

  private async write(plan: MonthlyPlan, entries: MonthlyPlanEntry[], by: string, ctx: TransactionContext): Promise<void> {
    const status = (await this.approvals.getForRecord('MONTHLY_PLAN', plan.id))?.status;
    const approved = status === 'MANAGER_APPROVED' || status === 'APPROVED';
    // Daily Plans exist only for an approved month: the others get theirs when they are approved.
    const sync = approved ? await planDailySync(plan.userId, changedDays(plan.entries, entries), this.daily, this.approvals) : null;
    const amendment = { by, at: this.now(), reason: 'Leave approved: its days were taken off the plan.', previous: plan.entries };
    const saved = await this.monthly.amend(plan.id, plan.revision, entries, amendment, ctx);
    if (!saved) throw AppError.conflict('The tour plan changed while the leave was being approved. Try again.');
    if (sync) await applyDailySync(plan.userId, sync, this.daily, ctx);
  }
}
