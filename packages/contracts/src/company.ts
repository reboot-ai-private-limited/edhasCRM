/** Company costs and net profit (2026-12-08). Money in paise, months `YYYY-MM`, days `YYYY-MM-DD`. */

export const COMPANY_EXPENSE_CATEGORIES = ['RENT', 'COURIER', 'UTILITIES', 'OFFICE', 'MARKETING', 'PROFESSIONAL', 'BANK', 'OTHER'] as const;
export type CompanyExpenseCategory = (typeof COMPANY_EXPENSE_CATEGORIES)[number];
export const COMPANY_EXPENSE_LABELS: Record<CompanyExpenseCategory, string> = {
  RENT: 'Rent',
  COURIER: 'Courier and freight',
  UTILITIES: 'Electricity and internet',
  OFFICE: 'Office',
  MARKETING: 'Marketing material',
  PROFESSIONAL: 'Professional fees',
  BANK: 'Bank charges',
  OTHER: 'Other',
};

export interface CompanyExpenseInput {
  date: string;
  category: CompanyExpenseCategory;
  amountPaise: number;
  paidTo: string | null;
  note: string | null;
}

export interface CompanyExpenseDto extends CompanyExpenseInput {
  id: string;
  attachment: { url: string; name: string } | null;
  createdByName: string;
  createdAt: string;
  updatedByName: string | null;
  updatedAt: string | null;
}

export const COST_KINDS = ['SALARY', 'INCENTIVE', 'TADA', 'GIFT', 'SERVICE', 'SAMPLE', 'OTHER'] as const;
export type CostKind = (typeof COST_KINDS)[number];
export const COST_LABELS: Record<CostKind, string> = { SALARY: 'Salary', INCENTIVE: 'Incentives', TADA: 'TA, DA and claims', GIFT: 'Doctor gifts', SERVICE: 'Doctor services', SAMPLE: 'Samples', OTHER: 'Company’s other costs' };
export type CostAmounts = Record<CostKind, number>;

export interface CompanyFigures {
  salesPaise: number;
  /** Sales whose purchase cost is unknown: not in the profit. */
  pendingSalesPaise: number;
  /** What the sold batches cost. */
  goodsPaise: number;
  grossPaise: number;
  costs: CostAmounts;
  expensesPaise: number;
  /** `grossPaise − expensesPaise`. */
  netPaise: number;
  split: CostSplit;
}

/** What the salary, TA/DA and other-expense figures are made of. */
export interface CostSplit {
  takeHomePaise: number;
  /** Cut from employees (PF, ESI and the like) and paid on by the company. */
  deductionsPaise: number;
  employerPaise: number;
  /** Bonus, incentive and other money added to salaries: already inside take-home. */
  bonusPaise: number;
  taPaise: number;
  daPaise: number;
  claimsPaise: number;
  other: Record<CompanyExpenseCategory, number>;
}

export interface CompanyReportDto {
  totals: CompanyFigures;
  months: Array<CompanyFigures & { month: string }>;
  /** `id` null: what belongs to no one employee. */
  employees: Array<{ id: string | null; name: string; costs: CostAmounts; taPaise: number; daPaise: number; claimsPaise: number; expensesPaise: number; salesPaise: number; pendingSalesPaise: number; grossPaise: number; netPaise: number }>;
  /** What was spent on each doctor against the sales reported for them. The same goods as distributor sales: never part of the profit. */
  doctors: Array<{ id: string; name: string; salesPaise: number; giftsPaise: number; servicesPaise: number; samplesPaise: number }>;
  details: Array<{ kind: CostKind; date: string; who: string; what: string; amountPaise: number }>;
  /** Salary in runs not yet finalized, in these months: not counted. */
  draftSalaryPaise: number;
  /** Gifts and services approved but not yet given, today: not counted. */
  committedPaise: number;
  /** Sample units of products never bought: no cost known. */
  unknownSampleUnits: number;
}
