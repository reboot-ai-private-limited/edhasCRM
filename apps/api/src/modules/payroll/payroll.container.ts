import type { Router } from 'express';
import type { ConfigReader } from '@/shared/config/readConfig.js';
import { FinalizePayrollUseCase, GeneratePayrollUseCase, GetPayrollRunUseCase, ListMyPayslipsUseCase, ListPayrollRunsUseCase, PayrollClock, withIncentives, type IncentiveLine } from './application/usecases/payroll.usecase.js';
import { adjustmentEffects } from './application/payrollCalc.js';
import { PAYROLL_CODES, PayrollRefusal } from './domain/payrollRefusal.js';
import { proratePaise } from '@/shared/money/paise.js';
import { AdjustPayrollUseCase, PayPayrollUseCase, PayrollOverviewUseCase } from './application/usecases/payrollAdjust.usecase.js';
import { PayrollWarningsUseCase } from './application/usecases/payrollWarnings.usecase.js';
import { PaidTotalsUseCase } from './application/usecases/paidTotals.usecase.js';
import { PayrollViews } from './application/payrollViews.js';
import type { AttendancePort, HrPort, IdentityPort } from './domain/ports.js';
import { MongoPayrollAdapter } from './infrastructure/mongoPayroll.adapter.js';
import { makePayrollControllers } from './interface/payroll.controller.js';
import { buildPayrollRouter } from './interface/payroll.route.js';
import type { PayrollPublicContract } from './payroll.public.js';

export interface PayrollContainer {
  contract: PayrollPublicContract;
  /** The incentive lines due on a run; Incentives is built above Payroll, so it is bound afterwards. */
  bindIncentives: (lines: (userId: string, month: string) => Promise<IncentiveLine[]>) => void;
  buildRouter: () => Router;
}

/**
 * Tier 5, the top of the graph. The Accountant's (or Admin's) monthly salary sheet (LLD payroll.md, HLD 7). Identity's, HR's,
 * Attendance's and Config's public contracts, passed in by the composition root, and Field Activity's "is the month's daily-report deadline past?". No approval anywhere.
 */
export function buildPayrollContainer(identity: IdentityPort, hr: HrPort, attendance: AttendancePort, config: ConfigReader, dcrWindowClosed: (month: string) => Promise<boolean> = async () => true): PayrollContainer {
  const runs = new MongoPayrollAdapter();
  const clock = new PayrollClock(config);
  let incentiveLines: (userId: string, month: string) => Promise<IncentiveLine[]> = async () => [];
  const generate = new GeneratePayrollUseCase(runs, identity, hr, attendance, clock, (userId, month) => incentiveLines(userId, month));
  const finalize = new FinalizePayrollUseCase(runs, clock, dcrWindowClosed);
  const get = new GetPayrollRunUseCase(runs);
  const list = new ListPayrollRunsUseCase(runs);
  const mine = new ListMyPayslipsUseCase(runs);
  const views = new PayrollViews(identity);
  return {
    bindIncentives: (lines: typeof incentiveLines) => {
      incentiveLines = lines;
    },
    contract: {
      getRunState: async (userId, month) => {
        const run = await runs.findByUserMonth(userId, month);
        return { finalized: run?.status === 'FINALIZED', paidOn: run?.paidAt ? await clock.calendarDateOf(run.paidAt) : null };
      },
      syncIncentiveLines: async (userId, month) => {
        const run = await runs.findByUserMonth(userId, month);
        if (!run) return;
        if (run.status !== 'DRAFT') throw new PayrollRefusal(PAYROLL_CODES.notDraft, `The ${month} salary is finalized, so it can no longer be changed.`);
        const adjustments = withIncentives(run.adjustments, await incentiveLines(userId, month), { id: run.generatedBy, role: 'ADMIN' }, clock.now());
        const { totalPaise } = adjustmentEffects(run.baseSalaryPaise, run.days, adjustments, run.payDays);
        const next = { adjustments, adjustmentPaise: totalPaise, netPayablePaise: run.originalNetPayablePaise + totalPaise, originalNetPayablePaise: run.originalNetPayablePaise };
        if (!(await runs.saveAdjustments(run.id, run.adjustments.length, next))) throw new PayrollRefusal(PAYROLL_CODES.changed, 'The salary run changed just now. Try again.');
      },
      listRunsForReport: async (range) =>
        (await runs.list(range, 100_000)).map((r) => ({
          runId: r.id,
          userId: r.userId,
          month: r.month,
          status: r.status,
          baseSalaryPaise: r.baseSalaryPaise,
          leaveDeductionPaise: r.leaveDeductionPaise,
          absentDeductionPaise: r.absentDeductionPaise,
          netPayablePaise: r.netPayablePaise,
          statutoryDeductionPaise: r.statutoryDeductionPaise ?? 0,
          incentivePaise: (r.adjustments ?? []).filter((a) => a.id.startsWith('incentive:')).reduce((n, a) => n + a.amountPaise, 0),
          bonusPaise: (r.adjustments ?? []).filter((a) => a.kind === 'AMOUNT' && a.amountPaise > 0 && !a.id.startsWith('incentive:')).reduce((n, a) => n + a.amountPaise, 0),
          expenseInRunPaise: (r.totalTaDaPaise ?? 0) + (r.reimbursementPaise ?? 0),
          employerContributionPaise: proratePaise(r.ctcLines.filter((l) => l.kind === 'EMPLOYER_CONTRIBUTION').reduce((n, l) => n + l.amountPaise, 0), 1, 12),
        })),
      generate: (actor, input) => generate.execute(actor, input), finalize: (id, by) => finalize.execute(id, by), get: (id) => get.execute(id), list: (filter) => list.execute(filter), isMonthFinalized: (userId, month) => runs.isFinalized(userId, month) },
    buildRouter: () => buildPayrollRouter(makePayrollControllers({ generate, finalize, get, list, mine, views, warnings: new PayrollWarningsUseCase(runs, identity, config), overview: new PayrollOverviewUseCase(runs, identity, clock), paidTotals: new PaidTotalsUseCase(runs), adjust: new AdjustPayrollUseCase(runs, clock, identity), payRun: new PayPayrollUseCase(runs, clock) })),
  };
}
