import type { IncentiveCuts, IncentivePayVia, IncentiveSlab } from '@edhas/contracts';

export interface SlabSet {
  scope: 'GRADE' | 'EMPLOYEE';
  refId: string;
  slabs: IncentiveSlab[];
  off: boolean;
}

export interface SlabRepositoryPort {
  list(): Promise<SlabSet[]>;
  save(set: SlabSet): Promise<void>;
  remove(scope: SlabSet['scope'], refId: string): Promise<void>;
}

export interface Incentive extends IncentiveCuts {
  id: string;
  userId: string;
  fromMonth: string;
  toMonth: string;
  /** Every month covered: the database refuses a second live incentive on any of them. */
  months: string[];
  /** `CANCELLED` is kept as history and shown nowhere. */
  status: 'APPROVED' | 'PAID' | 'REJECTED' | 'CANCELLED';
  targetPaise: number;
  achievedPaise: number;
  slabFromPercent: number;
  ratePercent: number;
  amountPaise: number;
  payVia: IncentivePayVia | null;
  salaryMonth: string | null;
  approvedByName: string;
  approvedAt: Date;
  paidOn: string | null;
  payMode: string | null;
  reference: string | null;
  paidByName: string | null;
  rejectReason: string | null;
}

export interface IncentiveRepositoryPort {
  /** `fromMonth`/`toMonth` keep those whose period ends inside them. Cancelled ones never. */
  list(filter: { userId?: string | undefined; fromMonth?: string | undefined; toMonth?: string | undefined; salaryMonth?: string | undefined }): Promise<Incentive[]>;
  findById(id: string): Promise<Incentive | null>;
  /** `null` when a month of it already has an approved or paid incentive. */
  create(input: Omit<Incentive, 'id'>): Promise<Incentive | null>;
  /** Only while the status is still `from`. */
  update(id: string, from: Incentive['status'], patch: Partial<Incentive>): Promise<boolean>;
  remove(id: string): Promise<void>;
}

/** One line added to a salary run; the id marks it as an incentive's. */
export interface SalaryLine {
  id: string;
  amountPaise: number;
  label: string;
  reason: string;
}

export interface IncentiveSources {
  /** Active field employees with their pay grade. */
  people(): Promise<Array<{ userId: string; name: string; gradeId: string | null; gradeName: string | null; isManager: boolean; downline: string[] }>>;
  grades(): Promise<Array<{ id: string; name: string }>>;
  nameOf(userId: string): Promise<string>;
  /** The target periods of these employees in a range of months. */
  targets(userIds: string[], fromMonth: string, toMonth: string): Promise<Array<{ userId: string; fromMonth: string; toMonth: string }>>;
  /** Target and achievement as the employee's own Targets screen has them, and the months with no approved sales report. */
  achievement(userId: string, fromMonth: string, toMonth: string): Promise<{ targetPaise: number; achievedPaise: number; waitingMonths: string[] }>;
  currentMonth(): Promise<string>;
  today(): Promise<string>;
  salary: {
    state(userId: string, month: string): Promise<{ finalized: boolean; paidOn: string | null }>;
    /** Brings a draft run's incentive lines up to date; nothing to do when the run is not generated yet. Refuses a finalized one. */
    sync(userId: string, month: string): Promise<void>;
  };
  announce(event: 'approved' | 'paid', incentive: Incentive): void;
}
