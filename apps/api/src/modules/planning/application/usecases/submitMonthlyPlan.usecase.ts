import type { ApprovalRequest } from '@/modules/approval/approval.public.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { MonthlyPlanRepositoryPort } from '../../domain/monthlyPlan.repository.port.js';
import { assertNoLeaveDays, assertNoOffDays, lastDayOf } from '../../domain/offDays.js';
import { monthRange } from '@/shared/time/businessTime.js';
import type { PlanDayLocks } from '../dayLocks.js';
import { OffDays } from '../offDays.js';
import type { PlanDeadlines } from '../planDeadlines.js';
import type { PlanSubmitter } from '../planSubmitter.js';

/**
 * Submit — or resubmit — the caller's whole month as one unit. Needs a live connection (LLD). The off days and leave days are checked
 * again, as they stand now: a holiday HR added, or a leave asked for, after the plan was saved has to be taken out of it before it can go.
 */
export class SubmitMonthlyPlanUseCase {
  constructor(
    private readonly plans: MonthlyPlanRepositoryPort,
    private readonly deadlines: PlanDeadlines,
    private readonly submitter: PlanSubmitter,
    private readonly offDays: OffDays = new OffDays(),
    /** A locked day isn't checked against today's routes: nobody can change it, so it must not stop the month from being sent. */
    private readonly locks?: PlanDayLocks,
  ) {}

  async execute(userId: string, planId: string): Promise<ApprovalRequest> {
    const plan = await this.plans.findById(planId);
    if (!plan || plan.userId !== userId) throw AppError.notFound('No such plan.');
    if (plan.entries.length === 0) throw AppError.badRequest('Plan at least one day first.', { field: 'entries' });
    const range = monthRange(plan.planMonth);
    const lastDay = lastDayOf(plan.entries, range.to);
    assertNoOffDays(plan.entries, await this.offDays.byDate(userId, range.from, lastDay));
    // So are the days of a leave asked for after the plan was saved (2026-11-30).
    assertNoLeaveDays(plan.entries, await this.offDays.lockedLeaveByDate(userId, range.from, lastDay));

    const locked = this.locks ? (await this.locks.lockedDays(plan)).locked : new Map<string, unknown>();

    return this.submitter.submit({
      kind: 'MONTHLY_PLAN',
      recordId: plan.id,
      ownerId: plan.userId,
      planKey: plan.planMonth,
      deadline: await this.deadlines.monthly(plan.planMonth),
      resubmitPolicy: await this.deadlines.monthlyResubmitPolicy(plan.planMonth),
      lateResubmits: plan.lateResubmits,
      days: plan.entries.map((day, i) => ({ day, field: `entries.${i}.` })).filter(({ day }) => !locked.has(day.planDate)),
      confirmRevision: (count, ctx) => this.plans.confirmRevision(plan.id, plan.revision, count, ctx),
    });
  }
}
