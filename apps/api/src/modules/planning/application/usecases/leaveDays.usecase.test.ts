import { beforeEach, describe, expect, it } from 'vitest';
import { AppError } from '@/shared/errors/AppError.js';
import type { MonthlyPlanEntry } from '../../domain/monthlyPlan.entity.js';
import type { PlanLeaveDay } from '../../domain/offDays.js';
import { LeavePlanClearer } from '../leavePlanClearer.js';
import { AmendDailyPlanUseCase } from './amendDailyPlan.usecase.js';
import { AmendMonthlyPlanUseCase } from './amendMonthlyPlan.usecase.js';
import { SetDailyPlanDoctorsUseCase } from './setDailyPlanDoctors.usecase.js';
import { Clock, inlineTransactions, planningKit } from './planningTestKit.js';
import { SetDailyPlanUseCase } from './setDailyPlan.usecase.js';
import { SubmitDailyPlanUseCase } from './submitDailyPlan.usecase.js';
import { SaveMonthlyPlanUseCase } from './saveMonthlyPlan.usecase.js';
import { SubmitMonthlyPlanUseCase } from './submitMonthlyPlan.usecase.js';

const MR = 'aaaaaaaaaaaaaaaaaaaaaaa1';
const ASM = 'aaaaaaaaaaaaaaaaaaaaaaa2';
const ROUTE = 'bbbbbbbbbbbbbbbbbbbbbbb1';
const OUT = 'bbbbbbbbbbbbbbbbbbbbbbb2';
const MONTH = '2026-10';

const entry = (planDate: string, overrides: Partial<MonthlyPlanEntry> = {}): MonthlyPlanEntry => ({
  planDate,
  returnDate: null,
  workingType: 'FIELD_WORK',
  dayKind: 'NORMAL',
  workWith: [],
  routeIds: [ROUTE],
  remarks: null,
  ...overrides,
});
const trip = (planDate: string, returnDate: string) => entry(planDate, { routeIds: [OUT], returnDate });
const days = (plan: { entries: MonthlyPlanEntry[] }) => plan.entries.map((e) => `${e.planDate}:${e.dayKind}`);
const leaveDay = (date: string, status: PlanLeaveDay['status'] = 'WAITING'): PlanLeaveDay => ({ date, leaveId: 'leave1', leaveType: 'Casual Leave', status });

async function refusal(promise: Promise<unknown>): Promise<{ message: string; field: unknown }> {
  const err = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppError);
  expect((err as AppError).statusCode).toBe(400);
  return { message: (err as AppError).message, field: ((err as AppError).publicDetails as { field?: unknown }).field };
}

describe('Tour Plan and leave (2026-11-30)', () => {
  let clock: Clock;
  let kit: ReturnType<typeof planningKit>;
  let leave: PlanLeaveDay[];
  let save: SaveMonthlyPlanUseCase;
  let submit: SubmitMonthlyPlanUseCase;
  let clearer: LeavePlanClearer;

  beforeEach(() => {
    clock = new Clock(new Date('2026-09-20T05:00:00Z'));
    kit = planningKit(clock);
    kit.users.add(ASM);
    kit.users.add(MR, { managerId: ASM });
    kit.routes.byUser.set(MR, [ROUTE, OUT]);
    kit.routes.types.set(OUT, 'OUT_STATION');
    leave = [];
    kit.offDays.bindLeave(async (userId, from, to) => (userId === MR ? leave.filter((d) => d.date >= from && d.date <= to) : []));
    save = new SaveMonthlyPlanUseCase(kit.monthlyPlans, kit.approvals, kit.views, kit.offDays);
    submit = new SubmitMonthlyPlanUseCase(kit.monthlyPlans, kit.deadlines, kit.submitter, kit.offDays);
    clearer = new LeavePlanClearer(kit.monthlyPlans, kit.dailyPlans, kit.approvals, kit.offDays, () => kit.deadlines.today(), clock.now);
  });

  it('shows the month’s leave days with the plan, waiting ones too', async () => {
    leave.push(leaveDay('2026-10-08'), leaveDay('2026-10-09', 'APPROVED'));
    const plan = await save.execute(MR, MONTH, [entry('2026-10-05')]);
    expect(plan.leaveDays.map((d) => `${d.date}:${d.status}`)).toEqual(['2026-10-08:WAITING', '2026-10-09:APPROVED']);
  });

  it('refuses a day planned on a waiting leave, naming the row, and frees it once the leave is gone', async () => {
    leave.push(leaveDay('2026-10-08'));
    expect(await refusal(save.execute(MR, MONTH, [entry('2026-10-05'), entry('2026-10-08')]))).toEqual({
      message: 'Thu, 8 Oct is your leave (Casual Leave, waiting for approval), so it can’t be planned.',
      field: 'entries.1.planDate',
    });
    leave = []; // rejected or withdrawn
    expect(days(await save.execute(MR, MONTH, [entry('2026-10-05'), entry('2026-10-08')]))).toEqual(['2026-10-05:NORMAL', '2026-10-08:NORMAL']);
  });

  it('refuses a trip that runs over a leave day, unlike an off day', async () => {
    leave.push(leaveDay('2026-10-14', 'APPROVED'));
    expect(await refusal(save.execute(MR, MONTH, [trip('2026-10-12', '2026-10-16')]))).toEqual({
      message: 'The trip runs over your leave on Wed, 14 Oct (Casual Leave). Change the trip’s dates.',
      field: 'entries.0.returnDate',
    });
  });

  it('checks again at submit: a leave asked for after the save stops the plan until that day is out', async () => {
    const plan = await save.execute(MR, MONTH, [entry('2026-10-05'), entry('2026-10-06')]);
    leave.push(leaveDay('2026-10-06'));
    expect((await refusal(submit.execute(MR, plan.id))).field).toBe('entries.1.planDate');
  });

  it('locks leave days from today on: a sick day already over doesn’t make an old plan impossible to edit', async () => {
    clock.set('2026-10-06T05:00:00Z');
    leave.push(leaveDay('2026-10-05', 'APPROVED'), leaveDay('2026-10-06', 'APPROVED'), leaveDay('2026-10-07'));
    expect([...(await kit.offDays.lockedLeaveByDate(MR, '2026-10-01', '2026-10-31')).keys()]).toEqual(['2026-10-06', '2026-10-07']);
  });

  describe('a leave approved later clears its days off the plan', () => {
    async function approvedPlan(entries: MonthlyPlanEntry[]) {
      const plan = await save.execute(MR, MONTH, entries);
      await submit.execute(MR, plan.id);
      clock.set('2026-10-03T05:00:00Z');
      await kit.approvals.decide('MONTHLY_PLAN', plan.id, 'APPROVED');
      return plan;
    }

    it('removes the day and its untouched Daily Plan, leaving the others and recording why', async () => {
      const plan = await approvedPlan([entry('2026-10-06'), entry('2026-10-07'), entry('2026-10-08')]);
      expect(await kit.dailyPlans.findByUserAndDate(MR, '2026-10-07')).not.toBeNull();
      expect(await clearer.clear(MR, ['2026-10-07'], ASM, {} as never)).toBe(1);
      const after = (await kit.monthlyPlans.findById(plan.id))!;
      expect(days(after)).toEqual(['2026-10-06:NORMAL', '2026-10-08:NORMAL']);
      expect(after.amendments.at(-1)).toMatchObject({ by: ASM, reason: 'Leave approved: its days were taken off the plan.' });
      expect(await kit.dailyPlans.findByUserAndDate(MR, '2026-10-07')).toBeNull();
      expect(await kit.dailyPlans.findByUserAndDate(MR, '2026-10-08')).not.toBeNull();
    });

    it('cuts a trip short to come back the day before the leave', async () => {
      const plan = await approvedPlan([trip('2026-10-12', '2026-10-16')]);
      await clearer.clear(MR, ['2026-10-15', '2026-10-16'], ASM, {} as never);
      const after = (await kit.monthlyPlans.findById(plan.id))!;
      expect(days(after)).toEqual(['2026-10-12:NORMAL', '2026-10-13:STAY', '2026-10-14:TRANSIT']);
      expect(after.entries[0]?.returnDate).toBe('2026-10-14');
      expect(await kit.dailyPlans.findByUserAndDate(MR, '2026-10-15')).toBeNull();
      expect((await kit.dailyPlans.findByUserAndDate(MR, '2026-10-14'))?.dayKind).toBe('TRANSIT');
    });

    it('leaves days already over alone, and changes nothing when no planned day is on leave', async () => {
      const plan = await approvedPlan([entry('2026-10-06'), entry('2026-10-07')]);
      clock.set('2026-10-06T05:00:00Z');
      expect(await clearer.clear(MR, ['2026-10-05'], ASM, {} as never)).toBe(0);
      expect(await clearer.clear(MR, ['2026-10-09'], ASM, {} as never)).toBe(0);
      expect(days((await kit.monthlyPlans.findById(plan.id))!)).toEqual(['2026-10-06:NORMAL', '2026-10-07:NORMAL']);
    });

    it('clears today too, with its untouched Daily Plan', async () => {
      const plan = await approvedPlan([entry('2026-10-06'), entry('2026-10-07')]);
      clock.set('2026-10-06T05:00:00Z');
      expect(await clearer.clear(MR, ['2026-10-06'], ASM, {} as never)).toBe(1);
      expect(days((await kit.monthlyPlans.findById(plan.id))!)).toEqual(['2026-10-07:NORMAL']);
      expect(await kit.dailyPlans.findByUserAndDate(MR, '2026-10-06')).toBeNull();
    });

    it('refuses saving or sending the Daily Plan of a day on leave', async () => {
      await approvedPlan([entry('2026-10-06')]);
      clock.set('2026-10-06T05:00:00Z');
      leave.push(leaveDay('2026-10-06'));
      const daily = (await kit.dailyPlans.findByUserAndDate(MR, '2026-10-06'))!;
      const send = new SubmitDailyPlanUseCase(kit.dailyPlans, kit.deadlines, kit.submitter, kit.approvals, kit.monthlyApproved, kit.scope, undefined, kit.offDays);
      expect((await refusal(send.execute(MR, daily.id))).message).toMatch(/is your leave/);
      const set = new SetDailyPlanUseCase(kit.dailyPlans, kit.approvals, kit.users, kit.submitter, kit.planDoctors, kit.scope, kit.views, undefined, kit.offDays);
      expect((await refusal(set.execute(MR, '2026-10-06', { workingType: 'MEETING', workWith: [], doctorIds: [] }))).field).toBe('planDate');
    });

    it('refuses a manager’s Daily Plan edit and a doctor list save on a day on leave', async () => {
      await approvedPlan([entry('2026-10-06')]);
      clock.set('2026-10-06T05:00:00Z');
      leave.push(leaveDay('2026-10-06', 'APPROVED'));
      const daily = (await kit.dailyPlans.findByUserAndDate(MR, '2026-10-06'))!;
      const doctors = new SetDailyPlanDoctorsUseCase(kit.dailyPlans, kit.approvals, kit.planDoctors, kit.views, kit.scope, kit.offDays);
      expect((await refusal(doctors.execute(MR, '2026-10-06', []))).message).toMatch(/is your leave/);
      const amend = new AmendDailyPlanUseCase(kit.dailyPlans, kit.users, kit.submitter, kit.deadlines, kit.views, () => async () => false, kit.scope, kit.approvals, undefined, undefined, undefined, kit.offDays);
      const body = { workingType: 'MEETING' as const, workWith: [], routeIds: [], remarks: null };
      expect((await refusal(amend.execute({ id: ASM, role: 'FIELD' } as never, daily.id, body, 'change'))).field).toBe('planDate');
    });

    it('lets Admin change a later day of an approved month while today is on leave', async () => {
      const plan = await approvedPlan([entry('2026-10-06'), entry('2026-10-08')]);
      clock.set('2026-10-06T05:00:00Z');
      leave.push(leaveDay('2026-10-06'));
      const amend = new AmendMonthlyPlanUseCase(kit.monthlyPlans, kit.users, kit.approvals, kit.submitter, kit.views, kit.offDays, clock.now, { deadlines: kit.deadlines, daily: kit.dailyPlans, transactions: inlineTransactions });
      const saved = await amend.execute({ id: 'admin', role: 'ADMIN' } as never, plan.id, [entry('2026-10-06'), entry('2026-10-09')], 'moved');
      expect(days(saved)).toEqual(['2026-10-06:NORMAL', '2026-10-09:NORMAL']);
    });

    it('clears a plan still waiting or in draft too, with no Daily Plans written for it', async () => {
      const plan = await save.execute(MR, MONTH, [entry('2026-10-06'), entry('2026-10-07')]);
      await clearer.clear(MR, ['2026-10-07'], ASM, {} as never);
      expect(days((await kit.monthlyPlans.findById(plan.id))!)).toEqual(['2026-10-06:NORMAL']);
      expect(await kit.dailyPlans.findByUserAndDate(MR, '2026-10-06')).toBeNull();
    });

    it('writes a Daily Plan for a waiting leave day at approval, but none for an approved one', async () => {
      const plan = await save.execute(MR, MONTH, [entry('2026-10-06'), entry('2026-10-07')]);
      await submit.execute(MR, plan.id);
      // Asked for after the plan was sent: one still waiting, one already approved by the time the month is.
      leave.push(leaveDay('2026-10-06'), leaveDay('2026-10-07', 'APPROVED'));
      clock.set('2026-10-03T05:00:00Z');
      await kit.approvals.decide('MONTHLY_PLAN', plan.id, 'APPROVED');
      expect(await kit.dailyPlans.findByUserAndDate(MR, '2026-10-06')).not.toBeNull();
      expect(await kit.dailyPlans.findByUserAndDate(MR, '2026-10-07')).toBeNull();
    });
  });
});
