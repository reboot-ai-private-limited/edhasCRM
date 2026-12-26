import { AppError } from '@/shared/errors/AppError.js';
import type { ApprovalsPort } from '../../domain/approvals.port.js';
import type { MonthlyPlanEntry } from '../../domain/monthlyPlan.entity.js';
import type { MonthlyPlanRepositoryPort } from '../../domain/monthlyPlan.repository.port.js';
import { assertEditable } from '../assertEditable.js';
import type { PlanPlaces } from '../planPlaces.js';
import type { PlanDayLocks } from '../dayLocks.js';
import { MonthlyPlanWriter } from '../monthlyPlanWriter.js';
import { OffDays } from '../offDays.js';
import type { MonthlyPlanView, PlanViews } from '../planViews.js';

/**
 * Create or replace the caller's plan for a month — every entry at once, `DRAFT` until submitted. No entry, and no day of a trip,
 * may fall on one of the employee's off days (weekly off, a holiday of their main HQ: decision-log 2026-10-22).
 */
export class SaveMonthlyPlanUseCase {
  private readonly writer: MonthlyPlanWriter;

  constructor(
    private readonly plans: MonthlyPlanRepositoryPort,
    private readonly approvals: ApprovalsPort,
    private readonly views: PlanViews,
    offDays: OffDays = new OffDays(),
    /** Locked days (decision-log 2026-11-18): a month that was approved can't have a worked or sent day changed. */
    private readonly locks?: PlanDayLocks,
    /** From → To days (2026-11-26). */
    places?: PlanPlaces,
  ) {
    this.writer = new MonthlyPlanWriter(plans, approvals, offDays, places);
  }

  async execute(userId: string, planMonth: string, entries: MonthlyPlanEntry[]): Promise<MonthlyPlanView> {
    const existing = await this.plans.findByUserAndMonth(userId, planMonth);
    const prepared = await this.writer.prepare(userId, planMonth, entries, async () => {
      if (existing) await assertEditable(this.approvals, 'MONTHLY_PLAN', existing.id);
      // Past the deadline the month is locked until Admin allows a late submission or reopens it (2026-11-27).
      if (!(await this.views.monthOpen(userId, planMonth, existing))) {
        throw AppError.badRequest('The deadline has passed. Ask Admin for a late-submission exception.', { field: 'planMonth' });
      }
    });

    if (this.locks) prepared.entries = await this.locks.keepLocked(existing, entries, prepared.entries);
    await this.locks?.assertUnchanged(existing, prepared.entries);
    const saved = await this.plans.save(userId, planMonth, prepared.entries, existing?.revision ?? null);
    if (!saved) throw AppError.conflict('This plan changed while you were saving it. Reload it and try again.');
    await this.writer.saveNext(userId, prepared);
    return this.views.monthly(saved);
  }
}
