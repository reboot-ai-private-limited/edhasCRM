/** Sales incentive (2026-12-08). Money in paise, months `YYYY-MM`. */

export interface IncentiveSlab {
  /** Achievement, as a percent of the target, from which this rate applies. */
  fromPercent: number;
  /** The percent of all achieved sales that is paid. */
  ratePercent: number;
}

export interface IncentiveSlabSet {
  scope: 'GRADE' | 'EMPLOYEE';
  /** The pay grade's or the employee's id. */
  refId: string;
  name: string;
  slabs: IncentiveSlab[];
  /** An employee with no incentive at all. */
  off: boolean;
}

export interface IncentiveSlabsDto {
  grades: IncentiveSlabSet[];
  employees: IncentiveSlabSet[];
  /** Field employees an exception can be added for. */
  choices: Array<{ userId: string; name: string }>;
}

/** The highest slab the achievement reaches; `null` below the lowest. */
export function reachedSlab(slabs: readonly IncentiveSlab[], targetPaise: number, achievedPaise: number): IncentiveSlab | null {
  if (targetPaise <= 0) return null;
  return [...slabs].sort((a, b) => b.fromPercent - a.fromPercent).find((s) => achievedPaise * 100 >= s.fromPercent * targetPaise) ?? null;
}

export const incentivePaise = (achievedPaise: number, ratePercent: number): number => Math.round((achievedPaise * ratePercent) / 100);

export interface IncentiveCuts {
  tdsPaise: number;
  pfPaise: number;
  otherCutPaise: number;
  otherCutNote: string | null;
  /** The employer's PF share: extra cost, not a cut. */
  employerPfPaise: number;
}

export type IncentivePayVia = 'SALARY' | 'SEPARATE';

export interface IncentiveFigures {
  userId: string;
  userName: string;
  gradeName: string | null;
  fromMonth: string;
  toMonth: string;
  targetPaise: number;
  achievedPaise: number;
  /** Whole percent, for showing; the slab is judged on the exact figures. */
  percent: number;
  slabFromPercent: number;
  ratePercent: number;
  amountPaise: number;
}

export interface IncentiveEligibleDto extends IncentiveFigures {
  /** `READY` can be approved. */
  state: 'IN_PROGRESS' | 'WAITING_SALES' | 'READY';
  /** Months of the period with no approved sales report. */
  waitingMonths: string[];
}

export type IncentiveStatus = 'APPROVED' | 'PAID' | 'REJECTED';

export interface IncentiveDto extends IncentiveFigures, IncentiveCuts {
  id: string;
  status: IncentiveStatus;
  netPaise: number;
  payVia: IncentivePayVia | null;
  salaryMonth: string | null;
  approvedByName: string;
  approvedAt: string;
  paidOn: string | null;
  payMode: string | null;
  reference: string | null;
  rejectReason: string | null;
  /** The sales were corrected after approval: what they are now. `null` when unchanged. */
  achievedNowPaise: number | null;
}

export interface ApproveIncentiveInput extends IncentiveCuts {
  userId: string;
  fromMonth: string;
  toMonth: string;
  payVia: IncentivePayVia;
  salaryMonth: string | null;
}
