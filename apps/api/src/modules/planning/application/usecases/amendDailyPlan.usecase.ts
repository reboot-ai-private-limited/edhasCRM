import type { PlanPlaces } from '../planPlaces.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { DailyPlan } from '../../domain/dailyPlan.entity.js';
import type { ApprovalsPort } from '../../domain/approvals.port.js';
import type { DailyPlanRepositoryPort } from '../../domain/dailyPlan.repository.port.js';
import type { MonthlyPlanRepositoryPort } from '../../domain/monthlyPlan.repository.port.js';
import { assertRoutesMatchTourPlan } from '../routeMatch.js';
import type { PlanDay } from '../../domain/plan.js';
import { leaveDayError } from '../../domain/offDays.js';
import type { OffDays } from '../offDays.js';
import type { UserDirectoryPort } from '../../domain/userDirectory.port.js';
import type { ManagerScope } from '../managerScope.js';
import type { Actor } from '../planAccess.js';
import type { PlanDeadlines } from '../planDeadlines.js';
import type { PlanSubmitter } from '../planSubmitter.js';
import type { DailyPlanView, PlanViews } from '../planViews.js';

/** Whether the employee has already reported the day (a DCR submitted), so its TA/DA no longer follows the plan. */
export type DayReportedCheck = (userId: string, planDate: string) => Promise<boolean>;

/**
 * A manager, HR or Admin changes an employee's Daily Plan for them — the way a day differs from the monthly plan, at the employee's
 * request. Allowed for Admin and for anyone above the employee in the chain; never for the employee, and never on their own plan.
 * The day is validated like any submit (the employee's own active routes and colleagues). A reason is required and the previous
 * body is kept on the plan.
 *
 * The plan's approval is untouched: an amended draft is still submitted by the employee; an already approved day stays approved
 * (the amender's authority is the approval — they can see and decide what they write). Refused from the end of the day on, and once
 * the employee has submitted that day's DCR, since TA/DA is worked out from the plan's routes.
 */
export class AmendDailyPlanUseCase {
  constructor(
    private readonly plans: DailyPlanRepositoryPort,
    private readonly users: UserDirectoryPort,
    private readonly submitter: PlanSubmitter,
    private readonly deadlines: PlanDeadlines,
    private readonly views: PlanViews,
    private readonly isDayReported: () => DayReportedCheck,
    private readonly scope: ManagerScope,
    private readonly approvals: ApprovalsPort,
    /** Writes an approved day's change back into the Tour Plan (decision-log 2026-11-18). */
    private readonly mirror?: (plan: DailyPlan, actorId: string) => Promise<void>,
    private readonly monthly?: MonthlyPlanRepositoryPort,
    /** From → To days (2026-11-26). */
    private readonly places?: PlanPlaces,
    private readonly offDays?: OffDays,
  ) {}

  async execute(actor: Actor, planId: string, body: Omit<PlanDay, 'dayKind'>, reason: string): Promise<DailyPlanView> {
    const plan = await this.plans.findById(planId);
    if (!plan) throw AppError.notFound('No such plan.');
    // An amendment edits the day's contents; whether it's a stay or transit day of a trip stays as the Monthly Plan set it.
    const typed: PlanDay = { ...body, dayKind: plan.dayKind };
    const day = this.places ? await this.places.normalize(typed, plan.userId) : typed;
    if (actor.id === plan.userId) throw AppError.forbidden('You can’t amend your own plan. Ask your manager.');
    if (actor.role !== 'ADMIN' && actor.role !== 'HR') {
      const chain = await this.users.getManagerChain(plan.userId);
      if (!chain.some((m) => m.id === actor.id)) throw AppError.notFound('No such plan.');
    }
    const today = await this.deadlines.today();
    if (plan.planDate < today) {
      throw AppError.conflict('That day is over, so its plan can no longer be amended.');
    }
    // An approved day is decided: Admin and HR can still change it, but only from tomorrow on.
    if (plan.planDate === today && (await this.approvals.getForRecord('DAILY_PLAN', plan.id))?.status === 'APPROVED') {
      throw AppError.conflict('That day is today and already approved, so its plan can no longer be amended. Only days after today can.');
    }
    if (await this.isDayReported()(plan.userId, plan.planDate)) {
      throw AppError.conflict('The daily report for this day is already submitted, so its plan can’t be amended. Ask Admin to reopen the report first.', {
        reason: 'PLAN_DAY_REPORTED',
      });
    }

    // Nobody changes a day on the employee's leave, waiting or approved (2026-11-30).
    const [leave] = (await this.offDays?.leaves(plan.userId, plan.planDate, plan.planDate)) ?? [];
    if (leave) throw leaveDayError(leave, 'planDate', false);

    // The routes are the Tour Plan's (decision-log 2026-11-19): a different route is a change to the Tour Plan, not to the day.
    if (this.monthly && day.dayKind === 'NORMAL') await assertRoutesMatchTourPlan(this.monthly, plan.userId, plan.planDate, day.routeIds, day.workingType);
    await this.submitter.validateDays(plan.userId, [{ day, field: '' }], await this.scope.routePeople(plan.userId));
    const { workingType, dayKind, workWith, routeIds, fromPlaceId, toPlaceId, workAt, returnDay, remarks } = plan;
    const saved = await this.plans.amend(plan.id, plan.revision, day, {
      by: actor.id,
      at: this.deadlines.now(),
      reason,
      previous: { workingType, dayKind, workWith, routeIds, fromPlaceId, toPlaceId, workAt, returnDay, remarks },
    });
    if (!saved) throw AppError.conflict('This plan changed while you were amending it. Reload it and try again.');
    const status = (await this.approvals.getForRecord('DAILY_PLAN', saved.id))?.status;
    if (status === 'APPROVED' || status === 'MANAGER_APPROVED') await this.mirror?.(saved, actor.id);
    return this.views.daily(saved);
  }
}
