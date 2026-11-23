import type { ApprovalRequest } from '@/modules/approval/approval.public.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { DailyPlanRepositoryPort } from '../../domain/dailyPlan.repository.port.js';
import type { MonthlyPlanRepositoryPort } from '../../domain/monthlyPlan.repository.port.js';
import { assertRoutesMatchTourPlan } from '../routeMatch.js';
import { assertMonthlyApproved, type MonthlyApprovedCheck } from '../monthlyGate.js';
import type { PlanDeadlines } from '../planDeadlines.js';
import type { ManagerScope } from '../managerScope.js';
import type { PlanSubmitter } from '../planSubmitter.js';

/** Submit — or resubmit — the caller's own Daily Plan. Needs a live connection (LLD). */
export class SubmitDailyPlanUseCase {
  constructor(
    private readonly plans: DailyPlanRepositoryPort,
    private readonly deadlines: PlanDeadlines,
    private readonly submitter: PlanSubmitter,
    private readonly monthlyApproved: MonthlyApprovedCheck,
    private readonly scope: ManagerScope,
    private readonly monthly?: MonthlyPlanRepositoryPort,
  ) {}

  async execute(userId: string, planId: string): Promise<ApprovalRequest> {
    const found = await this.plans.findById(planId);
    // Someone else's plan is "not found" — the owner is the only one who can submit it.
    if (!found || found.userId !== userId) throw AppError.notFound('No such plan.');
    await assertMonthlyApproved(this.monthlyApproved, userId, found.planDate);
    if (this.monthly) await assertRoutesMatchTourPlan(this.monthly, found.userId, found.planDate, found.routeIds, found.workingType);
    const plan = found;

    return this.submitter.submit({
      kind: 'DAILY_PLAN',
      recordId: plan.id,
      ownerId: plan.userId,
      planKey: plan.planDate,
      deadline: await this.deadlines.daily(plan.planDate),
      resubmitPolicy: await this.deadlines.dailyResubmitPolicy(plan.planDate),
      lateResubmits: plan.lateResubmits,
      days: [{ day: plan, field: '' }],
      alsoRoutesOf: await this.scope.routePeople(plan.userId),
      confirmRevision: (count, ctx) => this.plans.confirmRevision(plan.id, plan.revision, count, ctx),
    });
  }
}
