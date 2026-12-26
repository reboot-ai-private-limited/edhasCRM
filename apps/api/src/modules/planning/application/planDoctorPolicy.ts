import { AppError } from '@/shared/errors/AppError.js';
import type { DailyPlan } from '../domain/dailyPlan.entity.js';
import type { DailyPlanRepositoryPort } from '../domain/dailyPlan.repository.port.js';
import type { ApprovalsPort } from '../domain/approvals.port.js';
import type { DoctorDirectoryPort } from '../domain/doctorDirectory.port.js';
import { workPlaceOf, type PlannedDoctor, type WorkAt } from '../domain/plan.js';
import { planStatus } from './planViews.js';

/** Most doctors one day's plan may list. */
export const MAX_PLAN_DOCTORS = 50;

/**
 * Which doctors a day's plan may list: they must be assigned to the owner (or, for a manager, their downline) and, unless
 * the scope allows any route, be on one of the plan's routes. Also gives Planning its doctor directory and the report's
 * "days planned" count. A doctor planned but not called is missed for that day only — nothing carries over to later days.
 */
export class PlanDoctorPolicy {
  private doctors: DoctorDirectoryPort | null = null;

  constructor(
    private readonly plans: DailyPlanRepositoryPort,
    private readonly approvals: ApprovalsPort,
  ) {}

  /** Field Master Data sits beside Planning, so it is handed in after the containers are built. */
  bind(doctors: DoctorDirectoryPort): void {
    this.doctors = doctors;
  }

  directory(): DoctorDirectoryPort {
    if (!this.doctors) throw new Error('Planning: the doctor directory was never bound.');
    return this.doctors;
  }

  /** Over a month's approved plans in `from`–`to`: per doctor, the days they were planned. */
  async plannedDays(userId: string, from: string, to: string): Promise<Array<{ doctorId: string; plannedDays: number }>> {
    const days = new Map<string, number>();
    const plans = await this.plans.listForUser(userId, from, to);
    // One query for every plan's approval (2026-11-27), not one each.
    const requests = new Map((plans.length > 0 ? await this.approvals.listForRecords('DAILY_PLAN', plans.map((p) => p.id)) : []).map((r) => [r.recordId, r]));
    for (const plan of plans) {
      const status = planStatus(requests.get(plan.id) ?? null);
      if (status !== 'MANAGER_APPROVED' && status !== 'APPROVED') continue;
      for (const d of plan.doctors) days.set(d.doctorId, (days.get(d.doctorId) ?? 0) + 1);
    }
    return [...days].map(([doctorId, plannedDays]) => ({ doctorId, plannedDays }));
  }

  /** The active doctors assigned to any of `people`, each once, with their route and place. */
  private async assignedTo(people: string[]): Promise<Array<{ id: string; routeId: string; placeId?: string | undefined }>> {
    const lists = await Promise.all([...new Set(people)].map((p) => this.directory().listAssignedDoctors(p)));
    const seen = new Map<string, { id: string; routeId: string; placeId?: string | undefined }>();
    for (const d of lists.flat()) if (!seen.has(d.id)) seen.set(d.id, d);
    return [...seen.values()];
  }

  /**
   * The list a plan should carry: the doctors the MR picked (`pickedIds`), each once. Picked doctors must be assigned to the
   * owner — or, for a manager, to anyone in their downline (`scope.people`) — and, unless `scope.anyRoute` (managers), be
   * where the day works: at its working place (`workPlaceOf`), or for a day from before places, on one of its routes. `scope.max` is the
   * most doctors the day may list.
   */
  async validate(
    plan: Pick<DailyPlan, 'userId' | 'planDate' | 'routeIds'> & { toPlaceId?: string | null | undefined; fromPlaceId?: string | null | undefined; workAt?: WorkAt | null | undefined },
    pickedIds: string[],
    scope: { people: string[]; max: number; anyRoute?: boolean } = { people: [plan.userId], max: MAX_PLAN_DOCTORS },
  ): Promise<PlannedDoctor[]> {
    const picked = [...new Set(pickedIds)];
    const mine = new Map<string, { routeId: string; placeId?: string | undefined }>();
    for (const d of await this.assignedTo(scope.people)) mine.set(d.id, d);
    const routes = new Set(plan.routeIds);
    const place = workPlaceOf(plan);
    const where = (id: string) => (place ? mine.get(id)!.placeId === place : routes.has(mine.get(id)!.routeId));
    const notYours = picked.filter((id) => !mine.has(id));
    if (notYours.length > 0) {
      throw AppError.badRequest('A doctor in this plan isn’t one of your doctors.', { field: 'doctorIds', doctorIds: notYours });
    }
    const offRoute = scope.anyRoute ? [] : picked.filter((id) => !where(id));
    if (offRoute.length > 0) {
      throw AppError.badRequest(place ? 'A doctor in this plan is not at the place the day works at.' : 'A doctor in this plan is not on the routes planned for the day.', {
        field: 'doctorIds',
        doctorIds: offRoute,
      });
    }
    if (picked.length > scope.max) {
      throw AppError.badRequest(`A day can list at most ${scope.max} doctors.`, { field: 'doctorIds' });
    }
    return picked.map((doctorId) => ({ doctorId }));
  }
}
