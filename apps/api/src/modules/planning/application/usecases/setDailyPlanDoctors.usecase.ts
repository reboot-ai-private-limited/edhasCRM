import { AppError } from '@/shared/errors/AppError.js';
import type { ApprovalsPort } from '../../domain/approvals.port.js';
import type { DailyPlanRepositoryPort } from '../../domain/dailyPlan.repository.port.js';
import { leaveDayError } from '../../domain/offDays.js';
import { isFieldDay, workPlaceOf, type PlannedDoctor } from '../../domain/plan.js';
import type { OffDays } from '../offDays.js';
import { assertEditable } from '../assertEditable.js';
import type { PlanDoctorPolicy } from '../planDoctorPolicy.js';
import type { ManagerScope } from '../managerScope.js';
import type { DailyPlanView, PlanViews } from '../planViews.js';

/**
 * Set the doctors to call on the caller's plan for a day — also on a day inherited from the Monthly Plan, whose route stays
 * locked. Editable only while the plan is.
 */
export class SetDailyPlanDoctorsUseCase {
  constructor(
    private readonly plans: DailyPlanRepositoryPort,
    private readonly approvals: ApprovalsPort,
    private readonly policy: PlanDoctorPolicy,
    private readonly views: PlanViews,
    private readonly scope: ManagerScope,
    private readonly offDays?: OffDays,
  ) {}

  async execute(userId: string, planDate: string, doctorIds: string[]): Promise<DailyPlanView> {
    await this.views.assertNotAhead(planDate);
    const plan = await this.plans.findByUserAndDate(userId, planDate);
    if (!plan) throw AppError.notFound('Save the plan for this day first, then choose its doctors.');
    if (!isFieldDay(plan.workingType) && doctorIds.length > 0) {
      throw AppError.badRequest('Only a field work or doctor campaign day has doctors.', { field: 'doctorIds' });
    }
    await assertEditable(this.approvals, 'DAILY_PLAN', plan.id);
    // A day on leave, waiting or approved, can't be changed (2026-11-30).
    const [leave] = (await this.offDays?.leaves(userId, planDate, planDate)) ?? [];
    if (leave) throw leaveDayError(leave, 'planDate', false);
    // A manager picks no doctors (2026-11-27): theirs are the work-with people's, worked out again; the ids sent are ignored.
    const doctors: PlannedDoctor[] = !isFieldDay(plan.workingType)
      ? []
      : (await this.scope.isManager(userId))
        ? await this.scope.teamDoctors(userId, plan.planDate, workPlaceOf(plan), plan.workWith)
        : await this.policy.validate(plan, doctorIds, await this.scope.doctorScope(userId, plan.workWith));
    const saved = await this.plans.saveDoctors(plan.id, plan.revision, doctors);
    if (!saved) throw AppError.conflict('This plan changed while you were saving it. Reload it and try again.');
    return this.views.daily(saved);
  }
}
