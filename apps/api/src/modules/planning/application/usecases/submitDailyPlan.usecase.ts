import { isEditableBySubmitter, type ApprovalRequest } from '@/modules/approval/approval.public.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { DailyPlanRepositoryPort } from '../../domain/dailyPlan.repository.port.js';
import type { MonthlyPlanRepositoryPort } from '../../domain/monthlyPlan.repository.port.js';
import type { ApprovalsPort } from '../../domain/approvals.port.js';
import { leaveDayError } from '../../domain/offDays.js';
import { isFieldDay, workPlaceOf } from '../../domain/plan.js';
import type { OffDays } from '../offDays.js';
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
    private readonly approvals: ApprovalsPort,
    private readonly monthlyApproved: MonthlyApprovedCheck,
    private readonly scope: ManagerScope,
    private readonly monthly?: MonthlyPlanRepositoryPort,
    private readonly offDays?: OffDays,
  ) {}

  async execute(userId: string, planId: string): Promise<ApprovalRequest> {
    const found = await this.plans.findById(planId);
    // Someone else's plan is "not found" — the owner is the only one who can submit it.
    if (!found || found.userId !== userId) throw AppError.notFound('No such plan.');
    await assertMonthlyApproved(this.monthlyApproved, userId, found.planDate);
    if (this.monthly) await assertRoutesMatchTourPlan(this.monthly, found.userId, found.planDate, found.routeIds, found.workingType);
    await this.deadlines.assertNotAhead(found.planDate);
    // A day on leave, waiting or approved, can't be sent (2026-11-30).
    const [leave] = (await this.offDays?.leaves(userId, found.planDate, found.planDate)) ?? [];
    if (leave) throw leaveDayError(leave, 'planDate', false);
    let plan = found;

    // A manager's doctors are their work-with people's approved picks, refreshed here (2026-11-27). Only a plan that can still
    // be edited is touched; one already waiting or approved is refused by the submitter below.
    if (isFieldDay(plan.workingType) && (await this.scope.isManager(plan.userId))) {
      const request = await this.approvals.getForRecord('DAILY_PLAN', plan.id);
      if (!request || isEditableBySubmitter(request.status)) {
        const doctors = await this.scope.teamDoctors(plan.userId, plan.planDate, workPlaceOf(plan), plan.workWith);
        const changed = doctors.length !== plan.doctors.length || doctors.some((d, i) => d.doctorId !== plan.doctors[i]?.doctorId);
        if (changed) {
          const saved = await this.plans.saveDoctors(plan.id, plan.revision, doctors);
          if (!saved) throw AppError.conflict('This plan changed while it was being submitted. Reload it and try again.');
          plan = saved;
        }
      }
    }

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
