import type { FieldActivityPublicContract } from '@/modules/field-activity/field-activity.public.js';
import type { CostSourcesPort } from '@/modules/finance/domain/companyCosts.js';
import type { PayrollPublicContract } from '@/modules/payroll/payroll.public.js';
import type { SalesPublicContract } from '@/modules/sales/sales.public.js';
import { monthRange } from '@/shared/time/businessTime.js';

type CostSourcesPortIncentives = (range: { fromMonth: string; toMonth: string }) => Promise<Array<{ userId: string; month: string; amountPaise: number }>>;

/** The company's costs as the modules that own them record them. Payroll is built after Finance, so it is asked for late. */
export function makeCostSources(payroll: () => PayrollPublicContract, fieldActivity: FieldActivityPublicContract, sales: () => Pick<SalesPublicContract, 'listDoctorSales'>, incentives: CostSourcesPortIncentives): CostSourcesPort {
  return async ({ fromMonth, toMonth }) => {
    const [runs, expenses, spend, doctorLines, incentiveCosts] = await Promise.all([
      payroll().listRunsForReport({ fromMonth, toMonth }),
      fieldActivity.summarizeExpenses({ from: monthRange(fromMonth).from, to: monthRange(toMonth).to }),
      fieldActivity.listCompanySpend(),
      sales().listDoctorSales({ fromMonth, toMonth, statuses: ['APPROVED'] }),
      incentives({ fromMonth, toMonth }),
    ]);
    return { runs, expenses, ...spend, incentives: incentiveCosts, doctorSales: doctorLines.map((l) => ({ doctorId: l.doctorId, salesPaise: l.qty * (l.ptsPaise ?? 0) })) };
  };
}
