import { approvalRoutableAs } from '@edhas/contracts';
import { WorkWithOptionsUseCase } from './application/usecases/workWithOptions.usecase.js';
import type { Router } from 'express';
import { Types } from 'mongoose';
import { DailyPlanModel } from './infrastructure/dailyPlan.schema.js';
import type { SyncPublicContract } from '@/modules/sync/sync.public.js';
import { MongooseTransactionRunner } from '@/shared/db/mongooseTransactionRunner.js';
import { monthRange } from '@/shared/time/businessTime.js';
import { PlanDeadlines } from './application/planDeadlines.js';
import { makeReopenGrantHandler } from './application/reopenGrantHandler.js';
import { makeDailyPlanMirrorHandler, mirrorDayIntoMonth } from './application/dailyToMonthMirror.js';
import { PlanDayLocks } from './application/dayLocks.js';
import { PlanSubmitter } from './application/planSubmitter.js';
import { PlanViews } from './application/planViews.js';
import { makePlanningSource } from './application/syncSnapshot.js';
import { makePlanDoctorCards } from './application/planDoctorCards.js';
import { makeMonthlyPlanInheritHandler } from './application/monthlyPlanInheritHandler.js';
import { BackfillInheritedDaysUseCase } from './application/usecases/backfillInheritedDays.usecase.js';
import { ListPlanOwnerRoutesUseCase } from './application/usecases/listPlanOwnerRoutes.usecase.js';
import { DeleteMonthlyPlanUseCase } from './application/usecases/deleteMonthlyPlan.usecase.js';
import { AmendMonthlyPlanUseCase } from './application/usecases/amendMonthlyPlan.usecase.js';
import { AmendDailyPlanUseCase, type DayReportedCheck } from './application/usecases/amendDailyPlan.usecase.js';
import { PlanDoctorPolicy } from './application/planDoctorPolicy.js';
import { DoctorReleases } from './application/doctorReleases.js';
import { LeaverPlans } from './application/leaverPlans.js';
import { OffDays } from './application/offDays.js';
import { LeavePlanClearer } from './application/leavePlanClearer.js';
import type { PlanLeaveDaysSource, PlanOffDaysSource } from './domain/offDays.js';
import { ManagerScope } from './application/managerScope.js';
import { SetDailyPlanUseCase } from './application/usecases/setDailyPlan.usecase.js';
import { ListTeamRoutesUseCase, RouteOptionsUseCase } from './application/usecases/teamRoutes.usecase.js';
import { SuggestFromTeamUseCase } from './application/usecases/suggestFromTeam.usecase.js';
import { SetDailyPlanDoctorsUseCase } from './application/usecases/setDailyPlanDoctors.usecase.js';
import type { DoctorDirectoryPort } from './domain/doctorDirectory.port.js';
import { GetDailyPlanUseCase } from './application/usecases/getDailyPlan.usecase.js';
import { GetMonthlyPlanUseCase } from './application/usecases/getMonthlyPlan.usecase.js';
import { GrantLateSubmitUseCase } from './application/usecases/grantLateSubmit.usecase.js';
import { GetPlanStatusUseCase } from './application/usecases/getPlanStatus.usecase.js';
import { ListDailyPlansUseCase } from './application/usecases/listDailyPlans.usecase.js';
import { ListLateSubmitGrantsUseCase } from './application/usecases/listLateSubmitGrants.usecase.js';
import { ListMonthlyPlansUseCase } from './application/usecases/listMonthlyPlans.usecase.js';
import { RevokeLateSubmitUseCase } from './application/usecases/revokeLateSubmit.usecase.js';
import { SaveMonthlyPlanUseCase } from './application/usecases/saveMonthlyPlan.usecase.js';
import { SubmitDailyPlanUseCase } from './application/usecases/submitDailyPlan.usecase.js';
import { SubmitMonthlyPlanUseCase } from './application/usecases/submitMonthlyPlan.usecase.js';
import type { ApprovalsPort } from './domain/approvals.port.js';
import { dayTitle, describeEach, monthTitle } from '@/modules/approval/approval.public.js';
import type { ConfigProviderPort } from './domain/configProvider.port.js';
import type { PlanKind } from './domain/plan.js';
import type { RouteDirectoryPort } from './domain/routeDirectory.port.js';
import { withDayPlaces } from './application/planPlaceNames.js';
import { PlanPlaces } from './application/planPlaces.js';
import { PlanPlacesUseCase } from './application/usecases/planPlaces.usecase.js';
import type { UserDirectoryPort } from './domain/userDirectory.port.js';
import { MongoDailyPlanAdapter } from './infrastructure/mongoDailyPlan.adapter.js';
import { LateGrantsPlanAdapter } from './infrastructure/lateGrantsPlanAdapter.js';
import type { LateGrantsPublicContract } from '@/modules/lateGrants/lateGrants.public.js';
import { MongoMonthlyPlanAdapter } from './infrastructure/mongoMonthlyPlan.adapter.js';
import { makePlanningControllers } from './interface/planning.controller.js';
import { buildPlanningRouter } from './interface/planning.route.js';
import type { PlanningPublicContract } from './planning.public.js';

export interface PlanningContainer {
  contract: PlanningPublicContract;
  buildRouter: () => Router;
  /**
   * Planning sits below Field Activity, which needs its contract; so the check "has this day's DCR been submitted" is handed
   * back after both are built. Until then an amend fails closed.
   */
  bindDayReported(check: DayReportedCheck): void;
  /** Field Master Data (the MR's doctors) is built after Planning; handed in once it exists. */
  bindDoctorSources(doctors: DoctorDirectoryPort): void;
  /** HR (the weekly off and the holidays of an employee's main HQ) sits on Planning's tier; handed in once both exist. Until then no day is locked. */
  bindOffDays(source: PlanOffDaysSource): void;
  /** HR again: the days of the employee's leaves still in play, locked on the Tour Plan after today (2026-11-30). Until bound, none. */
  bindLeaveDays(source: PlanLeaveDaysSource): void;
  /** The one-off `migrate:inherit-monthly` script's entry point. */
  backfillInheritedDays(apply: boolean): Promise<{ approvedMonthlyPlans: number; dailyPlansWritten: number }>;
}

/** Identity's, Territory's, Approval's and Config's public contracts, passed in by the composition root. */
export function buildPlanningContainer(
  users: UserDirectoryPort,
  routes: RouteDirectoryPort,
  approvals: ApprovalsPort,
  sync: SyncPublicContract,
  config: ConfigProviderPort,
  lateGrants: LateGrantsPublicContract,
): PlanningContainer {
  // 1. Adapters
  const dailyPlans = new MongoDailyPlanAdapter();
  const monthlyPlans = new MongoMonthlyPlanAdapter();
  const grants = new LateGrantsPlanAdapter(lateGrants);
  const transactions = new MongooseTransactionRunner();

  // 2. Use cases
  const deadlines = new PlanDeadlines(config);
  const offDays = new OffDays(() => deadlines.today());
  const dayLocks = new PlanDayLocks(dailyPlans, approvals, deadlines);
  const reopenGrant = (kind: PlanKind) => makeReopenGrantHandler(kind, dailyPlans, monthlyPlans, grants, config, deadlines.now);
  // Plans are approved once, by the submitter's manager or by Admin, whoever acts first (managerOnly). A Daily Plan's
  // status lives in the approval module; an approved Monthly Plan writes its days into Daily Plans (see below).
  approvals.registerKind({ kind: 'DAILY_PLAN', finalApproverRoles: ['HR', 'ADMIN'], overrideRoles: ['HR', 'ADMIN'], managerOnly: true, routableAs: approvalRoutableAs('DAILY_PLAN'), onStatusChange: async (change, ctx) => { await makeDailyPlanMirrorHandler(dailyPlans, monthlyPlans, deadlines)(change, ctx); await reopenGrant('DAILY_PLAN')(change); }, onAutoApproved: makeDailyPlanMirrorHandler(dailyPlans, monthlyPlans, deadlines), describeRecords: describeEach((id) => dailyPlans.findById(id), (plan) => ({ title: dayTitle(plan.planDate), subtitle: null })) });
  approvals.registerKind({ kind: 'MONTHLY_PLAN', finalApproverRoles: ['HR', 'ADMIN'], overrideRoles: ['HR', 'ADMIN'], managerOnly: true, managerReopen: true, routableAs: approvalRoutableAs('MONTHLY_PLAN'), onAutoApproved: makeMonthlyPlanInheritHandler(monthlyPlans, dailyPlans, approvals, deadlines, offDays, dayLocks), describeRecords: describeEach((id) => monthlyPlans.findById(id), (plan) => ({ title: monthTitle(plan.planMonth), subtitle: null })), onStatusChange: async (change, ctx) => { await makeMonthlyPlanInheritHandler(monthlyPlans, dailyPlans, approvals, deadlines, offDays, dayLocks)(change, ctx); await reopenGrant('MONTHLY_PLAN')(change); } });
  const views = new PlanViews(approvals, grants, deadlines, offDays, dayLocks);
  const scope = new ManagerScope(users, config, routes, { plans: dailyPlans, approvals });
  const submitter = new PlanSubmitter(users, routes, approvals, grants, transactions, deadlines.now, scope);
  const planDoctors = new PlanDoctorPolicy(dailyPlans, approvals);
  const submitDaily = new SubmitDailyPlanUseCase(dailyPlans, deadlines, submitter, approvals, (u, m) => status.isMonthlyPlanApproved(u, m), scope, monthlyPlans, offDays);
  const setDoctors = new SetDailyPlanDoctorsUseCase(dailyPlans, approvals, planDoctors, views, scope, offDays);
  const teamRoutes = new ListTeamRoutesUseCase(users, routes, scope, planDoctors);
  const routeOptions = new RouteOptionsUseCase(users, routes, scope, planDoctors);
  const workWithOptions = new WorkWithOptionsUseCase(dailyPlans, users, scope);
  const planPlacesUseCase = new PlanPlacesUseCase(routes, users, scope, config);
  const teamSuggest = new SuggestFromTeamUseCase(dailyPlans, monthlyPlans, approvals, users, planDoctors, scope);
  const setDay = new SetDailyPlanUseCase(dailyPlans, approvals, users, submitter, planDoctors, scope, views, routes, offDays);
  const getDaily = new GetDailyPlanUseCase(dailyPlans, users, views, routes, () => planDoctors.directory());
  const listDaily = new ListDailyPlansUseCase(dailyPlans, views);
  const planPlaces = new PlanPlaces(routes, config);
  const saveMonthly = new SaveMonthlyPlanUseCase(monthlyPlans, approvals, views, offDays, dayLocks, planPlaces);
  const submitMonthly = new SubmitMonthlyPlanUseCase(monthlyPlans, deadlines, submitter, offDays, dayLocks);
  const getMonthly = new GetMonthlyPlanUseCase(monthlyPlans, users, views, routes);
  const listMonthly = new ListMonthlyPlansUseCase(monthlyPlans, views);
  const status = new GetPlanStatusUseCase(dailyPlans, monthlyPlans, approvals);
  const grantLate = new GrantLateSubmitUseCase(grants, users, config, deadlines.now);
  const listLateGrants = new ListLateSubmitGrantsUseCase(grants, users, deadlines.now);
  const revokeLate = new RevokeLateSubmitUseCase(grants, deadlines.now);
  const doctorReleases = new DoctorReleases(dailyPlans, approvals, deadlines);
  const leaverPlans = new LeaverPlans(dailyPlans, monthlyPlans, approvals);
  const leaveClearer = new LeavePlanClearer(monthlyPlans, dailyPlans, approvals, offDays, () => deadlines.today(), deadlines.now);

  // What the phone caches of Planning: the MR's own Plans, with their status for the day's gate.
  sync.registerSource(
    makePlanningSource({
      deadlines,
      daily: listDaily,
      monthly: listMonthly,
      offDays,
      users,
      windows: (userId, planMonth) => views.monthWindow(userId, planMonth),
      places: routes,
      // A manager's planned doctors with their details (2026-12-01), so Dr Call needn't read the whole team's list first.
      planDoctors: makePlanDoctorCards({ directory: () => planDoctors.directory(), isManager: (id) => scope.isManager(id), below: (id) => scope.routePeople(id) }),
    }),
  );
  let dayReported: DayReportedCheck = async () => {
    throw new Error('Planning: the day-reported check was never bound.');
  };
  const amendDaily = new AmendDailyPlanUseCase(dailyPlans, users, submitter, deadlines, views, () => dayReported, scope, approvals, async (plan, by) => {
    await mirrorDayIntoMonth(plan, by, monthlyPlans, deadlines.now());
  }, monthlyPlans, planPlaces, offDays);

  const planOwnerRoutes = new ListPlanOwnerRoutesUseCase(monthlyPlans, users, routes, scope);
  const amendMonthly = new AmendMonthlyPlanUseCase(monthlyPlans, users, approvals, submitter, views, offDays, deadlines.now, { deadlines, daily: dailyPlans, transactions }, dayLocks, planPlaces);

  const deleteMonthly = new DeleteMonthlyPlanUseCase(monthlyPlans, dailyPlans, approvals, deadlines, transactions);

  return {
    contract: {
      countPlannedDaysOnRoutes: async (routeIds, fromDate) =>
        routeIds.length === 0 ? 0 : DailyPlanModel.countDocuments({ planDate: { $gte: fromDate }, routeIds: { $in: routeIds.map((id) => new Types.ObjectId(id)) } }),
      countLeaverPlans: (userId, lastWorkingDay) => leaverPlans.count(userId, lastWorkingDay),
      closeLeaverPlans: (userId, lastWorkingDay) => leaverPlans.close(userId, lastWorkingDay),
      clearPlannedDaysForLeave: (userId, dates, by, ctx) => leaveClearer.clear(userId, dates, by, ctx),
      countPlansWithDoctor: (doctorId) => doctorReleases.count(doctorId),
      // A doctor has one assignee, so any editable plan listing it is that person's or a manager's above them: clear them all.
      releaseDoctor: (doctorId, _userId) => doctorReleases.release(doctorId, null),
      isDailyPlanApproved: (userId, planDate) => status.isDailyPlanApproved(userId, planDate),
      isMonthlyPlanApproved: (userId, planMonth) => status.isMonthlyPlanApproved(userId, planMonth),
      getDailyPlanDay: (userId, planDate) => status.day(userId, planDate),
      listDailyPlanDays: async (userId, from, to) => withDayPlaces(routes, await status.days(userId, from, to)),
      listDailyPlanDaysForUsers: (userIds, from, to) => status.daysForUsers(userIds, from, to),
      listPlannedDoctors: async (userId, planMonth) => {
        const range = monthRange(planMonth);
        const yesterday = new Date(Date.parse(await deadlines.today()) - 86_400_000).toISOString().slice(0, 10);
        const to = range.to < yesterday ? range.to : yesterday;
        return range.from > to ? [] : planDoctors.plannedDays(userId, range.from, to);
      },
      listMonthlyPlanDays: async (userId, planMonth) => withDayPlaces(routes, ((await monthlyPlans.findByUserAndMonth(userId, planMonth))?.entries ?? []).map((e) => ({ date: e.planDate, workingType: e.workingType, dayKind: e.dayKind, routeIds: e.routeIds, fromPlaceId: e.fromPlaceId ?? null, toPlaceId: e.toPlaceId ?? null, workAt: e.workAt ?? null, returnDay: e.returnDay ?? null }))),
      readTourPlanForExport: async (userId, planMonth) => {
        const plan = await monthlyPlans.findByUserAndMonth(userId, planMonth);
        if (!plan) return null;
        return {
          status: (await status.monthly(userId, planMonth)) ?? 'DRAFT',
          entries: plan.entries.map((e) => ({ date: e.planDate, workingType: e.workingType, dayKind: e.dayKind, routeIds: e.routeIds, fromPlaceId: e.fromPlaceId ?? null, toPlaceId: e.toPlaceId ?? null, workAt: e.workAt ?? null, returnDay: e.returnDay ?? null, workWith: e.workWith, remarks: e.remarks, returnDate: e.returnDate })),
          offDays: await offDays.forMonth(userId, planMonth),
          leaveDays: await offDays.leavesForMonth(userId, planMonth),
        };
      },
      getDailyPlanStatus: (userId, planDate) => status.daily(userId, planDate),
      getMonthlyPlanStatus: (userId, planMonth) => status.monthly(userId, planMonth),
    },
    backfillInheritedDays: (apply) => new BackfillInheritedDaysUseCase(monthlyPlans, dailyPlans, approvals, deadlines, transactions, offDays).execute(apply),
    bindDayReported: (check) => {
      dayReported = check;
    },
    bindDoctorSources: (doctors) => planDoctors.bind(doctors),
    bindOffDays: (source) => offDays.bind(source),
    bindLeaveDays: (source) => offDays.bindLeave(source),
    buildRouter: () =>
      buildPlanningRouter(
        makePlanningControllers({
          setDoctors,
          setDay,
          teamSuggest,
          teamRoutes,
          routeOptions,
          workWithOptions,
          planPlaces: planPlacesUseCase,
          listDaily,
          getDaily,
          submitDaily,
          saveMonthly,
          listMonthly,
          getMonthly,
          planOwnerRoutes,
          submitMonthly,
          grantLate,
          listLateGrants,
          revokeLate,
          amendDaily,
          amendMonthly,
          deleteMonthly,
        }),
      ),
  };
}
