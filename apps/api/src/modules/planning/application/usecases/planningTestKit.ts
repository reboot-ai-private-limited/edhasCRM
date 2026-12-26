import type { ApprovalRequest, ApprovalStatus } from '@/modules/approval/approval.public.js';
import { isEditableBySubmitter } from '@/modules/approval/approval.public.js';
import type { TransactionRunnerPort } from '@/shared/db/transaction.port.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { ApprovalKindDefinition } from '@/modules/approval/approval.public.js';
import { makeDailyPlanMirrorHandler } from '../dailyToMonthMirror.js';
import { PlanDayLocks } from '../dayLocks.js';
import { makeMonthlyPlanInheritHandler } from '../monthlyPlanInheritHandler.js';
import { AmendDailyPlanUseCase } from './amendDailyPlan.usecase.js';
import type { ApprovalsPort } from '../../domain/approvals.port.js';
import type { DailyPlan, PlanAmendment } from '../../domain/dailyPlan.entity.js';
import type { DailyPlanRepositoryPort } from '../../domain/dailyPlan.repository.port.js';
import type { LateSubmitGrant } from '../../domain/lateSubmitGrant.entity.js';
import type { LateSubmitGrantFilter, LateSubmitGrantRepositoryPort } from '../../domain/lateSubmitGrant.repository.port.js';
import type { MonthlyPlan, MonthlyPlanAmendment, MonthlyPlanEntry } from '../../domain/monthlyPlan.entity.js';
import type { MonthlyPlanRepositoryPort } from '../../domain/monthlyPlan.repository.port.js';
import type { PlanDay, PlanKind, PlannedDoctor, PlanSource } from '../../domain/plan.js';
import type { DirectoryUser, UserDirectoryPort } from '../../domain/userDirectory.port.js';
import type { MonthlyApprovedCheck } from '../monthlyGate.js';
import { PlanDeadlines } from '../planDeadlines.js';
import { PlanSubmitter } from '../planSubmitter.js';
import { PlanDoctorPolicy } from '../planDoctorPolicy.js';
import { ManagerScope } from '../managerScope.js';
import { SetDailyPlanUseCase } from './setDailyPlan.usecase.js';
import { SuggestFromTeamUseCase } from './suggestFromTeam.usecase.js';
import { SetDailyPlanDoctorsUseCase } from './setDailyPlanDoctors.usecase.js';
import { OffDays } from '../offDays.js';
import { PlanViews } from '../planViews.js';

/** In-memory fakes for Planning's use-case tests — no Mongo, no other module's internals. */

export class FakeDailyPlans implements DailyPlanRepositoryPort {
  rows = new Map<string, DailyPlan>();
  async findById(id: string) {
    return this.rows.get(id) ?? null;
  }
  async findByUserAndDate(userId: string, planDate: string) {
    return [...this.rows.values()].find((p) => p.userId === userId && p.planDate === planDate) ?? null;
  }
  async listForUser(userId: string, from: string, to: string) {
    return [...this.rows.values()]
      .filter((p) => p.userId === userId && p.planDate >= from && p.planDate <= to)
      .sort((a, b) => a.planDate.localeCompare(b.planDate));
  }
  async listForUsers(userIds: string[], from: string, to: string) {
    return [...this.rows.values()].filter((p) => userIds.includes(p.userId) && p.planDate >= from && p.planDate <= to).sort((a, b) => a.planDate.localeCompare(b.planDate));
  }
  async listForUsersOnDate(userIds: string[], planDate: string) {
    return [...this.rows.values()].filter((p) => userIds.includes(p.userId) && p.planDate === planDate);
  }
  async listWithDoctor(doctorId: string, fromDate: string, userId: string | null) {
    return [...this.rows.values()]
      .filter((p) => p.planDate >= fromDate && (!userId || p.userId === userId) && p.doctors.some((d) => d.doctorId === doctorId))
      .sort((a, b) => a.planDate.localeCompare(b.planDate));
  }
  async save(userId: string, planDate: string, day: PlanDay, expectedRevision: number | null) {
    const existing = await this.findByUserAndDate(userId, planDate);
    if ((existing?.revision ?? null) !== expectedRevision) return null;
    const plan: DailyPlan = {
      id: existing?.id ?? `plan-${this.rows.size + 1}`,
      userId,
      planDate,
      ...day,
      revision: (existing?.revision ?? 0) + 1,
      lateResubmits: existing?.lateResubmits ?? 0,
      source: existing?.source ?? 'MANUAL',
      plannedFrom: existing?.plannedFrom ?? null,
      doctors: existing?.doctors ?? [],
      amendments: existing?.amendments ?? [],
      updatedAt: new Date(),
    };
    this.rows.set(plan.id, plan);
    return plan;
  }
  async createInherited(userId: string, planDate: string, day: PlanDay) {
    if (await this.findByUserAndDate(userId, planDate)) return false;
    const id = `plan-${this.rows.size + 1}`;
    this.rows.set(id, { id, userId, planDate, ...day, source: 'MONTHLY', plannedFrom: null, doctors: [], amendments: [], revision: 1, lateResubmits: 0, updatedAt: new Date() });
    return true;
  }
  async saveDoctors(id: string, expectedRevision: number, doctors: PlannedDoctor[]) {
    const plan = this.rows.get(id);
    if (!plan || plan.revision !== expectedRevision) return null;
    const next = { ...plan, doctors, revision: plan.revision + 1, updatedAt: new Date() };
    this.rows.set(id, next);
    return next;
  }
  async saveOwnDay(id: string, expectedRevision: number, day: PlanDay, doctors: PlannedDoctor[], origin: { source: PlanSource; plannedFrom: PlanDay | null }) {
    const plan = this.rows.get(id);
    if (!plan || plan.revision !== expectedRevision) return null;
    const next = { ...plan, ...day, source: origin.source, plannedFrom: origin.plannedFrom, doctors, revision: plan.revision + 1, updatedAt: new Date() };
    this.rows.set(id, next);
    return next;
  }
  async amend(id: string, expectedRevision: number, day: PlanDay, amendment: PlanAmendment) {
    const plan = this.rows.get(id);
    if (!plan || plan.revision !== expectedRevision) return null;
    const next = { ...plan, ...day, revision: plan.revision + 1, amendments: [...plan.amendments, amendment], updatedAt: amendment.at };
    this.rows.set(id, next);
    return next;
  }
  async applyChange(id: string, revision: number, day: PlanDay) {
    const plan = this.rows.get(id);
    if (!plan || plan.revision !== revision) return false;
    this.rows.set(id, { ...plan, ...day, revision: revision + 1, updatedAt: new Date() });
    return true;
  }
  async deleteById(id: string, revision: number) {
    const plan = this.rows.get(id);
    if (!plan || plan.revision !== revision) return false;
    this.rows.delete(id);
    return true;
  }
  async confirmRevision(id: string, revision: number, countLateResubmit: boolean) {
    const plan = this.rows.get(id);
    if (!plan || plan.revision !== revision) return false;
    this.rows.set(id, { ...plan, revision: revision + 1, lateResubmits: plan.lateResubmits + (countLateResubmit ? 1 : 0) });
    return true;
  }
}

export class FakeMonthlyPlans implements MonthlyPlanRepositoryPort {
  rows = new Map<string, MonthlyPlan>();
  async findById(id: string) {
    return this.rows.get(id) ?? null;
  }
  async findByUserAndMonth(userId: string, planMonth: string) {
    return [...this.rows.values()].find((p) => p.userId === userId && p.planMonth === planMonth) ?? null;
  }
  async listForUser(userId: string, fromMonth: string, toMonth: string) {
    return [...this.rows.values()]
      .filter((p) => p.userId === userId && p.planMonth >= fromMonth && p.planMonth <= toMonth)
      .sort((a, b) => a.planMonth.localeCompare(b.planMonth));
  }
  async listFromMonth(planMonth: string) {
    return [...this.rows.values()].filter((p) => p.planMonth >= planMonth);
  }
  async save(userId: string, planMonth: string, entries: MonthlyPlanEntry[], expectedRevision: number | null) {
    const existing = await this.findByUserAndMonth(userId, planMonth);
    if ((existing?.revision ?? null) !== expectedRevision) return null;
    const plan: MonthlyPlan = {
      id: existing?.id ?? `month-${this.rows.size + 1}`,
      userId,
      planMonth,
      entries,
      amendments: existing?.amendments ?? [],
      ...(existing?.approvedEntries ? { approvedEntries: existing.approvedEntries } : {}),
      revision: (existing?.revision ?? 0) + 1,
      lateResubmits: existing?.lateResubmits ?? 0,
      updatedAt: new Date(),
    };
    this.rows.set(plan.id, plan);
    return plan;
  }
  async amend(id: string, expectedRevision: number, entries: MonthlyPlanEntry[], amendment: MonthlyPlanAmendment) {
    const plan = this.rows.get(id);
    if (!plan || plan.revision !== expectedRevision) return null;
    const next = { ...plan, entries, revision: plan.revision + 1, amendments: [...plan.amendments, amendment], updatedAt: amendment.at };
    this.rows.set(id, next);
    return next;
  }
  async recordApproved(id: string, entries: MonthlyPlanEntry[]) {
    const plan = this.rows.get(id);
    if (plan) this.rows.set(id, { ...plan, approvedEntries: entries });
  }
  async deleteById(id: string, revision: number) {
    const plan = this.rows.get(id);
    if (!plan || plan.revision !== revision) return false;
    this.rows.delete(id);
    return true;
  }
  async confirmRevision(id: string, revision: number, countLateResubmit: boolean) {
    const plan = this.rows.get(id);
    if (!plan || plan.revision !== revision) return false;
    this.rows.set(id, { ...plan, revision: revision + 1, lateResubmits: plan.lateResubmits + (countLateResubmit ? 1 : 0) });
    return true;
  }
}

export class FakeGrants implements LateSubmitGrantRepositoryPort {
  rows = new Map<string, LateSubmitGrant>();
  async findById(id: string) {
    return this.rows.get(id) ?? null;
  }
  private usable(g: LateSubmitGrant, now: Date) {
    return g.status === 'OPEN' && g.expiresAt > now;
  }
  async findUsable(userId: string, kind: PlanKind, planKey: string, now: Date) {
    return (
      [...this.rows.values()].find(
        (g) => g.userId === userId && g.kind === kind && g.planKey === planKey && this.usable(g, now),
      ) ?? null
    );
  }
  async create(input: Omit<LateSubmitGrant, 'id' | 'status' | 'usedAt' | 'revokedAt' | 'revokedBy'>, now: Date) {
    const same = [...this.rows.values()].filter(
      (g) => g.userId === input.userId && g.kind === input.kind && g.planKey === input.planKey && g.status === 'OPEN',
    );
    for (const g of same) if (g.expiresAt <= now) this.rows.set(g.id, { ...g, status: 'EXPIRED' });
    if (same.some((g) => g.expiresAt > now)) return null;
    const grant: LateSubmitGrant = { ...input, id: `grant-${this.rows.size + 1}`, status: 'OPEN', usedAt: null, revokedAt: null, revokedBy: null };
    this.rows.set(grant.id, grant);
    return grant;
  }
  async consume(id: string, now: Date) {
    const g = this.rows.get(id);
    if (!g || !this.usable(g, now)) return false;
    this.rows.set(id, { ...g, status: 'USED', usedAt: now });
    return true;
  }
  async revoke(id: string, revokedBy: string, now: Date) {
    const g = this.rows.get(id);
    if (!g || !this.usable(g, now)) return null;
    const revoked = { ...g, status: 'REVOKED' as const, revokedAt: now, revokedBy };
    this.rows.set(id, revoked);
    return revoked;
  }
  async list(filter: LateSubmitGrantFilter, page: { page: number; pageSize: number }) {
    const matches = [...this.rows.values()]
      .filter((g) => (!filter.userIds || filter.userIds.includes(g.userId)) && (!filter.kind || filter.kind === g.kind))
      .sort((a, b) => b.grantedAt.getTime() - a.grantedAt.getTime());
    return { items: matches.slice((page.page - 1) * page.pageSize, page.page * page.pageSize), total: matches.length };
  }
}

/** Just enough of the approval module: submit/resubmit, and a way to set a decision. */
export class FakeApprovals implements ApprovalsPort {
  requests = new Map<string, ApprovalRequest>();
  registered: string[] = [];
  definitions = new Map<string, ApprovalKindDefinition>();
  registerKind(definition: ApprovalKindDefinition) {
    this.registered.push(definition.kind);
    this.definitions.set(definition.kind, definition);
  }
  /**
   * Like the approval module: runs the kind's `onStatusChange` first and only moves the request if
   * it doesn't throw (the real one rolls the decision back).
   */
  async deleteForRecord(kind: string, recordId: string) {
    this.requests.delete(`${kind}:${recordId}`);
  }
  /** Like the approval module: an open request becomes REJECTED with the reason; false if it was not open. */
  async autoReject(kind: string, recordId: string, reason: string) {
    const request = this.requests.get(`${kind}:${recordId}`);
    if (!request || (request.status !== 'SUBMITTED' && request.status !== 'MANAGER_APPROVED')) return false;
    await this.decide(kind, recordId, 'REJECTED');
    void reason;
    return true;
  }
  async decide(kind: string, recordId: string, status: ApprovalStatus) {
    const request = this.requests.get(`${kind}:${recordId}`);
    if (!request) throw new Error('no request');
    const next = { ...request, status };
    await this.definitions.get(kind)?.onStatusChange?.(
      { requestId: request.id, kind, recordId, submitterId: request.submitterId, previousStatus: request.status, status, action: {} as never, request: next },
      {},
    );
    this.setStatus(kind, recordId, status);
  }
  async submit(input: { kind: string; recordId: string; submitterId: string }) {
    const key = `${input.kind}:${input.recordId}`;
    const existing = this.requests.get(key);
    if (existing && !isEditableBySubmitter(existing.status)) throw AppError.conflict('Already waiting.');
    const request: ApprovalRequest = {
      id: existing?.id ?? `req-${this.requests.size + 1}`,
      kind: input.kind,
      recordId: input.recordId,
      submitterId: input.submitterId,
      status: 'SUBMITTED',
      workflow: 'MANAGER_THEN_FINAL',
      cycle: (existing?.cycle ?? 0) + 1,
      submittedAt: new Date(),
      decidedAt: null,
      history: [],
    };
    this.requests.set(key, request);
    return request;
  }
  async getForRecord(kind: string, recordId: string) {
    return this.requests.get(`${kind}:${recordId}`) ?? null;
  }
  async listForRecords(kind: string, recordIds: string[]) {
    return recordIds.flatMap((id) => this.requests.get(`${kind}:${id}`) ?? []);
  }
  /** A decision at `at`; a rejection is appended to the history, where the resubmit window reads it. */
  setStatus(kind: string, recordId: string, status: ApprovalStatus, at = new Date()) {
    const request = this.requests.get(`${kind}:${recordId}`);
    if (!request) throw new Error('no request');
    const history =
      status === 'REJECTED' || status === 'WITHDRAWN'
        ? [
            ...request.history,
            {
              action: status === 'REJECTED' ? ('REJECT' as const) : ('WITHDRAW' as const),
              authority: status === 'REJECTED' ? ('MANAGER' as const) : ('SUBMITTER' as const),
              actorId: 'manager',
              actorRole: 'FIELD' as const,
              comment: 'no',
              at,
              resultingStatus: status,
              cycle: request.cycle,
            },
          ]
        : request.history;
    this.requests.set(`${kind}:${recordId}`, { ...request, status, history });
  }
}

export class FakeUsers implements UserDirectoryPort {
  users = new Map<string, DirectoryUser & { managerId: string | null; isBlocked: boolean; level: number }>();
  add(id: string, opts: { role?: DirectoryUser['role']; managerId?: string | null; status?: DirectoryUser['status']; level?: number } = {}) {
    this.users.set(id, {
      id,
      name: id,
      role: opts.role ?? 'FIELD',
      status: opts.status ?? 'active',
      managerId: opts.managerId ?? null,
      isBlocked: false,
      level: opts.level ?? 1,
    });
  }
  async getUserSummaries(ids: string[]) {
    return ids.flatMap((id) => this.users.get(id) ?? []);
  }
  async getManagerChain(userId: string) {
    const chain: DirectoryUser[] = [];
    let managerId = this.users.get(userId)?.managerId ?? null;
    while (managerId) {
      const manager = this.users.get(managerId);
      if (!manager) break;
      chain.push(manager);
      managerId = manager.managerId;
    }
    return chain;
  }
  async getDownline(managerId: string) {
    const below: DirectoryUser[] = [];
    const walk = (id: string) => {
      for (const u of this.users.values()) {
        if (u.managerId === id) {
          below.push(u);
          walk(u.id);
        }
      }
    };
    walk(managerId);
    return below;
  }
  async getDesignationLevels(userIds: string[]) {
    return userIds.flatMap((userId) => (this.users.has(userId) ? [{ userId, level: this.users.get(userId)!.level }] : []));
  }
  async isBlocked(userId: string) {
    return this.users.get(userId)?.isBlocked ?? false;
  }
  /** Designations by user id, for `namePeople`; a user not listed has none. */
  designations = new Map<string, string>();
  async namePeople(userIds: string[]) {
    return userIds.flatMap((id) => {
      const u = this.users.get(id);
      if (!u) return [];
      const designation = this.designations.get(id) ?? null;
      return [{ id, name: u.name, designation, label: designation ? `${u.name} (${designation})` : u.name }];
    });
  }
}

export class FakeRoutes {
  byUser = new Map<string, string[]>();
  /** Route types; a route not listed is `HQ`. */
  types = new Map<string, 'HQ' | 'EX_STATION' | 'OUT_STATION'>();
  /** Runs while the submit is validating — to interleave a concurrent edit. */
  onList: (() => Promise<void>) | undefined;
  async listRoutesForUser(userId: string) {
    await this.onList?.();
    return (this.byUser.get(userId) ?? []).map((id) => ({ id, routeType: this.types.get(id) ?? ('HQ' as const) }));
  }
  /** One batch for a whole downline: the union of what each of them holds, each route once. */
  async listRoutesForUsers(userIds: string[]) {
    await this.onList?.();
    const ids = [...new Set(userIds.flatMap((u) => this.byUser.get(u) ?? []))];
    return ids.map((id) => ({
      id,
      name: `Route ${id}`,
      hqId: 'hq-1',
      hqName: 'HQ 1',
      routeType: this.types.get(id) ?? ('HQ' as const),
      fromPlaceId: this.ends.get(id)?.from ?? null,
      toPlaceId: this.ends.get(id)?.to ?? null,
      distanceKm: null,
    }));
  }
  async listHoldersOfRoutes(routeIds: string[]) {
    return [...this.byUser.entries()].flatMap(([userId, held]) => held.filter((r) => routeIds.includes(r)).map((routeId) => ({ routeId, userId })));
  }
  /** Any id is a route named after it, except `gone` (unknown). */
  async getRoute(routeId: string) {
    const ends = this.ends.get(routeId);
    return routeId === 'gone'
      ? null
      : { id: routeId, name: `Route ${routeId}`, routeType: this.types.get(routeId) ?? ('HQ' as const), fromPlaceId: ends?.from ?? null, toPlaceId: ends?.to ?? null };
  }
  /** Places (2026-11-26): a route's two ends, and the places of the HQ each user is based in. */
  ends = new Map<string, { from: string; to: string; status?: 'active' | 'inactive' }>();
  placesByUser = new Map<string, string[]>();
  async findRouteBetween(a: string, b: string) {
    for (const [id, e] of this.ends) {
      if ((e.from === a && e.to === b) || (e.from === b && e.to === a)) return { id, name: `Route ${id}`, routeType: this.types.get(id) ?? ('HQ' as const), status: e.status ?? ('active' as const) };
    }
    return null;
  }
  async listPlacesForUsers(userIds: string[]) {
    const ids = [...new Set(userIds.flatMap((u) => this.placesByUser.get(u) ?? []))];
    return ids.map((id) => ({ id, hqId: 'hq-1', hqName: 'HQ 1', name: `Place ${id}`, type: 'HQ' as const, isHqTown: false }));
  }
  /** Any id is a place named after it, except `gone` (unknown). */
  async getPlaces(placeIds: string[]) {
    return placeIds.filter((id) => id !== 'gone').map((id) => ({ id, name: `Place ${id}` }));
  }
  async anchorRouteForPlace(placeId: string) {
    for (const [id, e] of this.ends) if (e.to === placeId || e.from === placeId) return id;
    return null;
  }
}

export class FakeConfig {
  values: Record<string, string> = {
    BUSINESS_TIMEZONE: 'Asia/Kolkata', DAY_START_TIME: '00:00', FY_START_MONTH: 'APRIL', FY_CLOSED_YEARS: 'NONE',
    DAILY_PLAN_SUBMIT_CUTOFF_TIME: '10:00',
    MONTHLY_PLAN_SUBMIT_CUTOFF_DATE: '28',
    LATE_PLAN_GRANT_BY_MANAGER: 'false',
    LATE_PLAN_GRANT_VALID_HOURS: '24',
    LATE_PLAN_GRANT_MAX_HOURS: '744',
    DAILY_PLAN_RESUBMIT_GRACE_MINUTES: '30',
    DAILY_PLAN_RESUBMIT_LATEST_TIME: '11:30',
    MONTHLY_PLAN_RESUBMIT_GRACE_HOURS: '24',
    PLAN_RESUBMIT_GRACE_MAX: '2',
  };
  async get(key: string) {
    const value = this.values[key];
    if (value === undefined) throw AppError.internal('INTERNAL', { reason: 'CONFIG_KEY_MISSING', key });
    return value;
  }
}

export const inlineTransactions: TransactionRunnerPort = { run: (fn) => fn({}) };

/** A settable clock. */
export class Clock {
  constructor(public current: Date) {}
  now = () => this.current;
  set(iso: string) {
    this.current = new Date(iso);
  }
}

export function planningKit(clock: Clock) {
  const users = new FakeUsers();
  const routes = new FakeRoutes();
  const approvals = new FakeApprovals();
  const config = new FakeConfig();
  const dailyPlans = new FakeDailyPlans();
  const monthlyPlans = new FakeMonthlyPlans();
  const grants = new FakeGrants();
  const deadlines = new PlanDeadlines(config, clock.now);
  /** Unbound: no day is locked. A test that needs off days or leave binds its own list. */
  const offDays = new OffDays(() => deadlines.today());
  const views = new PlanViews(approvals, grants, deadlines, offDays);
  const scope = new ManagerScope(users, config, routes, { plans: dailyPlans, approvals });
  const submitter = new PlanSubmitter(users, routes, approvals, grants, inlineTransactions, clock.now, scope);
  approvals.registerKind({
    kind: 'MONTHLY_PLAN',
    finalApproverRoles: ['ADMIN'],
    onStatusChange: makeMonthlyPlanInheritHandler(monthlyPlans, dailyPlans, approvals, deadlines, offDays, new PlanDayLocks(dailyPlans, approvals, deadlines)),
  });
  approvals.registerKind({ kind: 'DAILY_PLAN', finalApproverRoles: ['ADMIN'], onStatusChange: makeDailyPlanMirrorHandler(dailyPlans, monthlyPlans, deadlines) });
  /** Dates (`userId:YYYY-MM-DD`) whose DCR the test says is already submitted. */
  const reported = new Set<string>();
  /** Months (`userId:YYYY-MM`) whose Monthly Plan the test says is not approved; every other month is. */
  const monthlyBlocked = new Set<string>();
  const monthlyApproved: MonthlyApprovedCheck = async (u, m) => !monthlyBlocked.has(`${u}:${m}`);
  const amend = new AmendDailyPlanUseCase(dailyPlans, users, submitter, deadlines, views, () => async (u, d) => reported.has(`${u}:${d}`), scope, approvals, undefined, monthlyPlans);
  /** Each user's visible doctors, and the calls they made (`userId` → `{ doctorId, date }`), as the test sets them. */
  const doctors = new Map<string, Array<{ id: string; routeId: string; placeId?: string }>>();
  const calls: Array<{ userId: string; doctorId: string; date: string }> = [];
  const planDoctors = new PlanDoctorPolicy(dailyPlans, approvals);
  planDoctors.bind({ listAssignedDoctors: async (userId) => doctors.get(userId) ?? [], getDoctorNames: async (ids) => ids.map((id) => ({ id, name: `Dr ${id}` })) });
  const setDoctors = new SetDailyPlanDoctorsUseCase(dailyPlans, approvals, planDoctors, views, scope);
  const teamSuggest = new SuggestFromTeamUseCase(dailyPlans, monthlyPlans, approvals, users, planDoctors, scope);
  const setDay = new SetDailyPlanUseCase(dailyPlans, approvals, users, submitter, planDoctors, scope, views);
  return { offDays, scope, setDay, teamSuggest, doctors, calls, planDoctors, setDoctors, users, routes, approvals, config, dailyPlans, monthlyPlans, grants, deadlines, views, submitter, amend, reported, monthlyBlocked, monthlyApproved };
}

/**
 * Test seam: writes a day's draft the way the monthly inheritance or a manager's amendment leaves one. The employee has no
 * save of their own any more — only doctors — so tests that need a plan to exist seed it here.
 */
export class SeedDailyPlan {
  constructor(
    private readonly plans: FakeDailyPlans,
    private readonly views: PlanViews,
  ) {}
  async execute(userId: string, planDate: string, day: PlanDay) {
    const existing = await this.plans.findByUserAndDate(userId, planDate);
    const saved = await this.plans.save(userId, planDate, day, existing?.revision ?? null);
    return this.views.daily(saved!);
  }
}
