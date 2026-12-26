import { buildAttendanceContainer } from '@/modules/attendance/attendance.container.js';
import { buildApprovalContainer } from '@/modules/approval/approval.container.js';
import { buildConfigContainer } from '@/modules/config/config.container.js';
import { buildFieldActivityContainer } from '@/modules/field-activity/field-activity.container.js';
import { buildFieldMasterDataContainer } from '@/modules/field-master-data/field-master-data.container.js';
import { buildHealthContainer } from '@/modules/health/health.container.js';
import { buildHrContainer } from '@/modules/hr/hr.container.js';
import { buildDocumentsContainer } from '@/modules/documents/documents.container.js';
import { buildTeamContainer } from '@/modules/team/team.container.js';
import { buildInboxContainer } from '@/modules/inbox/inbox.container.js';
import { buildIdentityContainer } from '@/modules/identity/identity.container.js';
import { buildMarketingContainer } from '@/modules/marketing/marketing.container.js';
import { buildPayrollContainer } from '@/modules/payroll/payroll.container.js';
import { expenseLockGuard, payrollLockGuard } from '@/modules/lateGrants/application/standardGuards.js';
import { buildLateGrantsContainer } from '@/modules/lateGrants/lateGrants.container.js';
import { buildPlanningContainer } from '@/modules/planning/planning.container.js';
import { buildRemindersContainer } from '@/modules/reminders/reminders.container.js';
import { buildReportsContainer } from '@/modules/reports/reports.container.js';
import { buildFinanceContainer } from '@/modules/finance/finance.container.js';
import { buildIncentivesContainer } from '@/modules/incentives/incentives.container.js';
import { makeIncentiveSources } from './incentiveSources.js';
import { buildSalesContainer } from '@/modules/sales/sales.container.js';
import { buildSyncContainer } from '@/modules/sync/sync.container.js';
import { env } from '@/config/env.js';
import { parseBoolean, readConfigOr } from '@/shared/config/readConfig.js';
import { buildPushSender } from '@/shared/push/fcmPushSender.adapter.js';
import { PushNotifier } from '@/shared/push/pushNotifier.js';
import { appEvents } from '@/shared/events/appEvents.js';
import { registerPushEvents } from './pushEvents.js';
import { registerCompositionSyncSources } from './syncSources.js';
import { makeCostSources } from './companyCosts.js';
import { makeOffboarding } from './offboarding.js';
import { buildTerritoryContainer } from '@/modules/territory/territory.container.js';

export interface AppContainers {
  health: ReturnType<typeof buildHealthContainer>;
  config: ReturnType<typeof buildConfigContainer>;
  identity: ReturnType<typeof buildIdentityContainer>;
  territory: ReturnType<typeof buildTerritoryContainer>;
  approval: ReturnType<typeof buildApprovalContainer>;
  lateGrants: ReturnType<typeof buildLateGrantsContainer>;
  planning: ReturnType<typeof buildPlanningContainer>;
  hr: ReturnType<typeof buildHrContainer>;
  inbox: ReturnType<typeof buildInboxContainer>;
  team: ReturnType<typeof buildTeamContainer>;
  reminders: ReturnType<typeof buildRemindersContainer>;
  documents: ReturnType<typeof buildDocumentsContainer>;
  sync: ReturnType<typeof buildSyncContainer>;
  fieldActivity: ReturnType<typeof buildFieldActivityContainer>;
  fieldMasterData: ReturnType<typeof buildFieldMasterDataContainer>;
  sales: ReturnType<typeof buildSalesContainer>;
  finance: ReturnType<typeof buildFinanceContainer>;
  incentives: ReturnType<typeof buildIncentivesContainer>;
  marketing: ReturnType<typeof buildMarketingContainer>;
  payroll: ReturnType<typeof buildPayrollContainer>;
  attendance: ReturnType<typeof buildAttendanceContainer>;
  reports: ReturnType<typeof buildReportsContainer>;
}

/**
 * Pure composition — no DB writes here. Seeding (the fixed Role rows, the bootstrap Admin, pay
 * components, leave types) is an explicit, operator-triggered action via `pnpm --filter @edhas/api
 * seed` (see `scripts/seed.ts`). The one exception is SystemConfig: `server.ts` tops up any setting
 * that has no row yet at start (idempotent, never overwrites a value), so a new setting is never hidden.
 */
export function buildContainers(): AppContainers {
  // Tier 0 — Health and Config depend on no other modules.
  const health = buildHealthContainer();
  const config = buildConfigContainer();

  // Tier 1 — Identity depends only on Config's public contract, per MODULE_TIERS.
  const identity = buildIdentityContainer(config.contract);

  // Tier 2 — Territory depends only on Identity's public contract (RouteAssignment's user checks).
  const territory = buildTerritoryContainer(identity.contract, config.contract);

  // Identity sits below Territory, so the employee wizard's "set the HQ" comes through a port.
  identity.bindHqAssigner((userId, hqId, actorId) => territory.contract.assignUserHq(userId, hqId, actorId));

  identity.bindCoverageAssigner((userId, input, actorId) => territory.contract.assignUserCoverage(userId, input, actorId));
  identity.bindRouteAssigner((userId, routeIds, actorId) => territory.contract.assignUserRoutes(userId, routeIds, actorId));

  // Tier 2 — Approval reads Identity (who manages the submitter, right now) and Config (which
  // kinds skip the final stage).
  const approval = buildApprovalContainer(identity.contract, config.contract);

  // Tier 2 — Sync: the daily report's push. A registry — it knows no kind until an owning module
  // registers one, so it needs only Identity (who is sending) and Config (its limits).
  const sync = buildSyncContainer(identity.contract, config.contract);

  // Late Grants: per-employee exceptions to deadlines. Below Planning so a deadline can spend one; lock guards are added by the modules that own settled state.
  const lateGrants = buildLateGrantsContainer(identity.contract, config.contract);

  // Tier 3 — Planning: who the submitter and their managers are (Identity), which Routes they
  // cover (Territory), the approval workflow its Plans go through, and the deadlines (Config).
  const planning = buildPlanningContainer(identity.contract, territory.contract, approval.contract, sync.contract, config.contract, lateGrants.contract);

  // Tier 3 — HR: employees and Pay Bands (Identity), their HQ (Territory), the LEAVE workflow
  // (Approval), the leave-year and weekly-off settings (Config).
  const hr = buildHrContainer(identity.contract, territory.contract, approval.contract, sync.contract, config.contract);

  // HR shares Planning's tier, so a Monthly Plan's locked days (weekly off, holidays of the employee's main HQ) come through a port.
  planning.bindOffDays((userId, from, to) => hr.contract.listPlanOffDays(userId, from, to));
  // And the days of a leave still in play (2026-11-30): locked on the Tour Plan after today.
  planning.bindLeaveDays((userId, from, to) => hr.contract.listPlanLeaveDays(userId, from, to));

  // Tier 3 — Inbox: messages an Admin sends to an audience. Resolves it against Identity (who, in which role, HQ and Zone) and checks Zones and HQs with Territory.
  // Every message it saves is also pushed to the phones of the people it reaches (Firebase key in the env; off or unset: Inbox only).
  const push = new PushNotifier(identity.contract, buildPushSender(env.FIREBASE_SERVICE_ACCOUNT_JSON), () =>
    readConfigOr(config.contract, 'PUSH_ENABLED', parseBoolean, true),
  );
  const inbox = buildInboxContainer(identity.contract, territory.contract, config.contract, push);

  // Tier 3 — Documents: the library of files an Admin shares with everyone or with named employees. Checks the named people with Identity.
  const documents = buildDocumentsContainer(identity.contract);

  // Tier 3 — Field Master Data: employees and their downline (Identity), the Routes Doctors and Chemists sit on and an MR covers (Territory), the NEW_DOCTOR workflow
  // (Approval), the daily report's push, where an offline-added Doctor arrives (Sync), and the visibility
  // and auto-assign switches (Config).
  const fieldMasterData = buildFieldMasterDataContainer(identity.contract, territory.contract, approval.contract, sync.contract, config.contract);

  // Tier 4 — Field Activity: the daily core (DCR, calls, expenses, TA/DA). It consumes almost everything below it.
  const fieldActivity = buildFieldActivityContainer(identity.contract, planning.contract, fieldMasterData.contract, territory.contract, approval.contract, sync.contract, hr.contract, config.contract, lateGrants.contract);

  planning.bindDoctorSources(fieldMasterData.contract);
  planning.bindDayReported((userId, date) => fieldActivity.contract.hasQualifyingDcr(userId, date));
  // Leave and the Tour Plan (2026-11-30): an approved leave clears its days off the plan; leave can't be asked over a day already worked on.
  const sentDailyPlan = new Set(['SUBMITTED', 'MANAGER_APPROVED', 'APPROVED']);
  hr.bindPlans(
    (userId, dates, by, ctx) => planning.contract.clearPlannedDaysForLeave(userId, dates, by, ctx),
    async (userId, dates) => {
      const sorted = [...dates].sort();
      const wanted = new Set(sorted);
      const sent = (await planning.contract.listDailyPlanDays(userId, sorted[0]!, sorted[sorted.length - 1]!)).find((d) => wanted.has(d.date) && sentDailyPlan.has(d.status));
      if (sent) return { date: sent.date, how: 'DAILY_PLAN_SENT' };
      const reported = (await fieldActivity.contract.listReportedDates(userId, sorted[0]!, sorted[sorted.length - 1]!)).find((d) => wanted.has(d));
      return reported ? { date: reported, how: 'REPORTED' } : null;
    },
  );

  // Tier 4 — Sales & Orders: monthly stock counts at Chemists and Distributors (Field Master Data), who may see whose (Identity), the daily push (Sync).
  const sales = buildSalesContainer(identity.contract, fieldMasterData.contract, sync.contract, approval.contract, config.contract, { hasUsable: async (userId, kind, month) => (await lateGrants.contract.gate.findUsable(userId, kind, month)) !== null }, {
    doctors: {
      describe: async (doctorId) => {
        const d = await fieldMasterData.contract.getDoctor(doctorId);
        const area = d?.placeId ? ((await territory.contract.getPlace(d.placeId))?.name ?? '') : '';
        return { name: d?.name ?? '(removed)', specialty: d?.specialty ?? '', clinicName: d?.clinicName ?? null, area };
      },
      isMine: (userId, doctorId) => fieldMasterData.contract.isAssignedToDoctor(userId, doctorId),
      listMine: async (userId) => (await fieldMasterData.contract.listAssignedDoctors(userId)).map((d) => d.id),
    },
    // Approved services count in the month they were asked for, accepted gifts in the month they were allotted.
    costs: {
      list: async (doctorIds) => {
        const timeZone = (await config.contract.get('BUSINESS_TIMEZONE')) || 'Asia/Kolkata';
        const monthOf = (at: Date) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit' }).format(at);
        const services = (await fieldActivity.contract.listServicesForDoctors(doctorIds)).filter((s) => s.status === 'APPROVED').map((s) => ({ doctorId: s.doctorId, month: monthOf(s.createdAt), servicesPaise: s.amountPaise, giftsPaise: 0 }));
        const gifts = (await fieldActivity.contract.listGiftsForDoctors(doctorIds)).filter((g) => g.status === 'PENDING' || g.status === 'DONE').map((g) => ({ doctorId: g.doctorId, month: monthOf(g.allocatedAt), servicesPaise: 0, giftsPaise: g.amountPaise }));
        return [...services, ...gifts];
      },
    },
  });

  // Tier 5 — Attendance: each day of a field employee's month as holiday, off, leave, strike, present or absent. Reads Identity, HR, Planning, Field Activity and Config; owns no data.
  // Purchase invoices, suppliers and product-sales profit (2026-12-08).
  const userName = async (userId: string) => (await identity.contract.findUserSummary(userId))?.name ?? null;
  const finance = buildFinanceContainer(fieldMasterData.contract, async (userId) => (await userName(userId)) ?? 'Unknown', config.contract, () => sales.contract.listDeliveredLines(), {
    product: async (id) => (await fieldMasterData.contract.getProduct(id))?.name ?? null,
    distributor: async (id) => (await fieldMasterData.contract.getDistributor(id))?.name ?? null,
    doctor: async (id) => (await fieldMasterData.contract.getDoctor(id))?.name ?? null,
    user: userName,
  }, makeCostSources(() => payroll.contract, fieldActivity.contract, () => sales.contract, (range) => incentives.contract.costs(range)));
  // Sales incentives (2026-12-08). Its reads of the modules built below it are made when asked.
  const incentives = buildIncentivesContainer(makeIncentiveSources(identity.contract, config.contract, () => marketing.contract, () => reports.contract, () => payroll.contract));
  fieldActivity.bindDayOrders((userId, date) => sales.contract.listOrders({ userId, from: date, to: date, limit: 200 }));
  const attendance = buildAttendanceContainer(identity.contract, hr.contract, planning.contract, fieldActivity.contract, config.contract);

  // Tier 6 — Marketing: Visuals, Campaigns and Targets. Reads the downline (Identity), Products (Field Master Data) and order totals (Sales).
  const marketing = buildMarketingContainer(identity.contract, fieldMasterData.contract, sales.contract, config.contract);

  // Field Master Data sits below the modules that point at its doctors, so a doctor's deactivate/delete counts them, and cleans the
  // editable Daily Plans it leaves, through their contracts.
  fieldMasterData.bindDoctorReferences({
    count: async (doctorId) => {
      const [plannedDays, records, visuals] = await Promise.all([
        planning.contract.countPlansWithDoctor(doctorId),
        fieldActivity.contract.countDoctorRecords(doctorId),
        marketing.contract.countDoctorVisuals(doctorId),
      ]);
      return { plannedDays, ...records, visuals };
    },
    release: (doctorId, userId) => planning.contract.releaseDoctor(doctorId, userId),
  });

  // Same for distributors: their payments, orders and stock are Sales', so a distributor's delete counts and erases them through its contract.
  fieldMasterData.bindDistributorReferences({
    count: (distributorId) => sales.contract.countDistributorHistory(distributorId),
    erase: (distributorId) => sales.contract.eraseDistributorHistory(distributorId),
  });

  // Tier 6 — Payroll: base salary and who is active (Identity), approved unpaid leave (HR), what was paid in the month (Field Activity).
  const payroll = buildPayrollContainer(identity.contract, hr.contract, attendance.contract, config.contract, (month) => fieldActivity.contract.isDcrWindowClosed(month));

  // HR sits below Payroll, so it asks through a port: once a month's salary is finalized, that employee's leave in the month is locked.
  hr.bindPayrollLock((userId, month) => payroll.contract.isMonthFinalized(userId, month));
  // Same for the daily reports: once a month's salary is finalized, its reports are locked (decision-log 2026-11-05).
  fieldActivity.bindPayrollLock((userId, month) => payroll.contract.isMonthFinalized(userId, month));

  // Settled money closes the door on late entries: a finalized salary run, a finalized or paid expense month (see lateGrants/standardGuards.ts).
  lateGrants.contract.addLockGuard(payrollLockGuard((userId, month) => payroll.contract.isMonthFinalized(userId, month)));
  lateGrants.contract.addLockGuard(expenseLockGuard((userId, month) => fieldActivity.contract.getExpenseMonthState(userId, month)));

  // Tier 7 — Reports: read-only reports for the Admin, over Sales, Field Master Data and Identity. Owns no data.
  const reports = buildReportsContainer(identity.contract, fieldMasterData.contract, sales.contract, fieldActivity.contract, territory.contract, payroll.contract, planning.contract, attendance.contract, marketing.contract, config.contract, hr.contract);

  // Tier 7 — Team: a manager's view of their downline. Reads Identity, Territory, Planning, Field Activity, HR, Config, Reports, Sales and Field Master Data; owns no data.
  const team = buildTeamContainer(identity.contract, territory.contract, planning.contract, fieldActivity.contract, hr.contract, config.contract, reports.contract, sales.contract, fieldMasterData.contract, approval.contract, inbox.contract, identity.contract, attendance.contract);

  // Tier 7 — Reminders: deadline reminders to employees and "N not submitted" / "N waiting" messages to managers, through the Inbox (which also pushes). Owns only its dedupe marks.
  const reminders = buildRemindersContainer(identity.contract, hr.contract, planning.contract, fieldActivity.contract, sales.contract, approval.contract, inbox.contract, config.contract);

  // Territory sits below the modules whose records point at its Zones, HQs and Routes, so what a permanent delete would leave pointing at nothing is counted
  // through their public contracts and handed to it here.
  // The route grid warns when someone holds doctors at a place none of their ticked routes reaches (2026-11-29).
  territory.bindHeldDoctors(async (userIds) =>
    (await fieldMasterData.contract.listAssignedDoctorsForUsers(userIds)).filter((d) => d.placeId).map((d) => ({ userId: d.assignedUserId, placeId: d.placeId })),
  );
  territory.bindReferenceCounter(async ({ zoneIds, hqIds, routeIds }) => {
    const [onRoutes, holidays, plannedDays] = await Promise.all([
      fieldMasterData.contract.countOnRoutes(routeIds),
      hr.contract.countHolidaysScopedTo({ zoneIds, hqIds }),
      planning.contract.countPlannedDaysOnRoutes(routeIds, new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })),
    ]);
    return { ...onRoutes, holidays, plannedDays };
  });

  // Identity sits below every module that holds what a leaving employee had: deactivation releases it through their contracts.
  identity.bindOffboarding(
    makeOffboarding({ territory: territory.contract, fieldMasterData: fieldMasterData.contract, planning: planning.contract, hr: hr.contract, marketing: marketing.contract, approval: approval.contract }),
  );

  // Territory and Config sit at or below Sync's tier, so they can't register with it themselves; their
  // slices of the phone's cache are wired here, from their public contracts.
  registerCompositionSyncSources({ sync: sync.contract, territory: territory.contract, config: config.contract });

  registerPushEvents(inbox.contract, config.contract);
  payroll.bindIncentives((userId, month) => incentives.contract.salaryLines(userId, month));
  appEvents.on('payroll.paid', (e) => incentives.contract.salaryPaid(e.userId, e.month));
  // Someone else changed an employee's records (a decision, a reopen, an exception, an amend): their phone's next pull is fresh, not
  // the copy saved up to a minute ago (2026-11-28).
  const fresh = (userId: string) => sync.forgetSnapshots(userId);
  appEvents.on('approval.decided', (e) => fresh(e.submitterId));
  appEvents.on('approval.reopened', (e) => fresh(e.submitterId));
  appEvents.on('submit.exception.granted', (e) => fresh(e.userId));
  appEvents.on('monthly.plan.amended', (e) => fresh(e.userId));
  appEvents.on('sample.request.done', (e) => fresh(e.userId));
  appEvents.on('gift.request.reviewed', (e) => fresh(e.userId));
  appEvents.on('user.unblocked', (e) => fresh(e.userId));
  // Whatever is still waiting for a late entry in a month that has just been settled is closed — it could no longer be used safely.
  appEvents.on('period.settled', async ({ userId, month, source }) => {
    const kinds = source === 'PAYROLL' ? (['DAILY_PLAN', 'MONTHLY_PLAN'] as const) : (['DAILY_PLAN', 'MONTHLY_PLAN', 'EXPENSE_SUBMIT', 'EXPENSE_APPROVE'] as const);
    await lateGrants.contract.gate.closeForPeriod(userId, [...kinds], month);
  });

  return { health, config, lateGrants, identity, territory, approval, planning, hr, inbox, team, reminders, documents, fieldMasterData, sync, fieldActivity, sales, finance, incentives, marketing, payroll, attendance, reports };
}
