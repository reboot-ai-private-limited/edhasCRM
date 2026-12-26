import type { Expense } from './domain/expense.entity.js';
import type { ExpenseMonthSummary } from './domain/records.repository.port.js';
import type { CallFigures, DcrMonthSummary } from './application/usecases/dcrReports.usecase.js';
import type { DoctorServiceView } from './application/usecases/servicesAndGifts.usecase.js';
import type { DayActivity } from './application/usecases/getDayActivity.usecase.js';
import type { DcrSummary } from './application/usecases/getDcrSummary.usecase.js';

export type { Expense } from './domain/expense.entity.js';
export type { ExpenseMonthSummary } from './domain/records.repository.port.js';
export type { CallFigures, DcrMonthSummary } from './application/usecases/dcrReports.usecase.js';
export type { DoctorServiceView } from './application/usecases/servicesAndGifts.usecase.js';
export type { DayActivity } from './application/usecases/getDayActivity.usecase.js';
export type { DcrSummary } from './application/usecases/getDcrSummary.usecase.js';

export interface CompanySpend {
  gifts: Array<{ date: string; userId: string | null; doctorId: string; what: string; amountPaise: number }>;
  services: Array<{ date: string; userId: string | null; doctorId: string; what: string; amountPaise: number }>;
  /** Samples handed to doctors in calls (the employee's stock was already counted when credited). */
  given: Array<{ date: string; doctorId: string; productId: string; quantity: number }>;
  samples: Array<{ date: string; userId: string; productId: string; quantity: number }>;
  committedPaise: number;
}

/**
 * The only thing another module may import from `field-activity/`. Money is whole paise, months `YYYY-MM`,
 * dates calendar days (`YYYY-MM-DD`).
 */
export interface FieldActivityPublicContract {
  /**
   * The missed-DCR job's question (HLD 10 §2): did this user report this day? True once their DCR is
   * `SUBMITTED`, `MANAGER_APPROVED` or `APPROVED` (sign-off B7's working assumption: submitted counts).
   * `REJECTED`, `WITHDRAWN`, `REOPENED` and no DCR are all false.
   */
  hasQualifyingDcr(userId: string, date: string): Promise<boolean>;
  /** Whether every day of the month (`YYYY-MM`) is past its daily-report deadline (`DCR_SUBMIT_CUTOFF_DAY`), or there is no deadline. Payroll waits for it before it finalizes a run. */
  isDcrWindowClosed(month: string): Promise<boolean>;
  /** The days in a range (both ends inclusive) this user reported — `hasQualifyingDcr` for a whole calendar. Sorted. */
  listReportedDates(userId: string, from: string, to: string): Promise<string[]>;
  /** `listReportedDates` for many people at once (2026-11-27). */
  listReportedDatesForUsers(userIds: string[], from: string, to: string): Promise<Array<{ userId: string; dates: string[] }>>;
  /**
   * Payroll's input: what was marked `PAID` for this user *during* the month (by paid date in the business timezone, not by
   * report day — a payment made after a month was finalized lands in the next one) — TA, DA, and the manual
   * reimbursements (travel, meals, other) as `reimbursementPaise`. Only `PAID` rows count: an approved but unpaid
   * claim must not reach a payroll run.
   */
  getPaidTaDaTotal(userId: string, month: string): Promise<{ taPaise: number; daPaise: number; reimbursementPaise: number }>;
  /**
   * Where one employee's month of expenses stands, for Late Grants' lock guards: sent to the approver (`submitted`), finalized for
   * payout, or with any row already paid. All false for a month with nothing.
   */
  getExpenseMonthState(userId: string, month: string): Promise<{ submitted: boolean; finalized: boolean; hasPaid: boolean }>;
  /** Among these employees, who has expenses in the month (`YYYY-MM`) but has not sent them to the approver — the reminder job's question. */
  listUnsubmittedExpenseUsers(month: string, userIds: string[]): Promise<string[]>;
  /** The accepted expenses by employee and report month over a date range (both ends inclusive): TA, DA, manual claims, paid and unpaid — the TA/DA report's input. */
  summarizeExpenses(range: { from: string; to: string }): Promise<ExpenseMonthSummary[]>;
  /** Where each of these employees' month of expenses stands (`DRAFT` = not sent, `SUBMITTED` = with the approver, `APPROVED`, `REJECTED`) with the TA, DA and other claimed in it: a manager's team expense report. Everyone asked for is answered. */
  listExpenseMonthSummaries(userIds: string[], month: string): Promise<Array<{ userId: string; status: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED'; taPaise: number; daPaise: number; otherPaise: number; totalPaise: number }>>;
  /** One employee's expense month as they see it: its state, what is paid, and each day's TA, DA and other claims with the notes. The caller has already checked who may read it. */
  getExpenseStatement(userId: string, month: string): Promise<{ status: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED'; paidPaise: number; totals: { taPaise: number; daPaise: number; otherPaise: number; totalPaise: number }; days: Array<{ date: string; taPaise: number; daPaise: number; otherPaise: number; totalPaise: number; others: Array<{ amountPaise: number; remarks: string | null }> }> }>;
  /**
   * What company costs read (2026-12-08): gifts given, services done and samples credited, each dated the business day it happened,
   * and what is approved but not yet given.
   */
  listCompanySpend(): Promise<CompanySpend>;
  /** The accepted TA and DA of each employee over a date range (both ends inclusive), paid and unpaid together, cancelled left out — the Sales Dashboard's TA and DA columns. */
  summarizeTaDaByUser(range: { from: string; to: string }): Promise<Array<{ userId: string; taPaise: number; daPaise: number }>>;
  /** The accepted expense rows in a date range, oldest day first, at most `limit` (default 2000); optionally one employee's — the report's day-by-day drill-down. */
  listAcceptedExpenses(filter: { from: string; to: string; userId?: string; limit?: number }): Promise<Expense[]>;
  /** Every employee's reported days, calls, follow-ups, geofence results and late submissions by month over a date range — the DCR report's input. */
  summarizeDcrs(range: { from: string; to: string }): Promise<DcrMonthSummary[]>;
  /** Doctor calls per employee per day over a range (both ends inclusive), days with none left out: only calls of a final DCR (approved while daily reports need approval, submitted or later once Admin lets them through with `DCR` in `APPROVAL_AUTO_APPROVE_KINDS`) — the Attendance calendar's input. */
  countDoctorCallsByDay(range: { from: string; to: string }): Promise<Array<{ userId: string; date: string; count: number }>>;
  /**
   * Call average and coverage (2026-11-27): the counted daily reports of a range (both ends inclusive; final by the daily-report approval
   * rule) with their doctor and chemist calls, and each employee's doctor calls per Doctor. Optionally only these employees.
   */
  callFigures(range: { from: string; to: string }, userIds?: string[]): Promise<CallFigures>;
  /** The Doctors this employee called on in their reported days of a range (both ends inclusive). */
  listCalledDoctorIds(userId: string, range: { from: string; to: string }): Promise<string[]>;
  /** Calls per Doctor in the reported days of a range (both ends inclusive), by any employee — the visit-frequency report's input. */
  countDoctorCalls(range: { from: string; to: string }): Promise<Array<{ doctorId: string; count: number }>>;
  /** What points at one doctor here, for its deactivate/delete warning: calls ever made on it, gifts not handed over, services not done. */
  countDoctorRecords(doctorId: string): Promise<{ calls: number; openGifts: number; openServices: number }>;
  /** The reports' input: this user's DCRs in the range, each with its status, counts and money. */
  getDcrSummary(userId: string, range: { from: string; to: string }): Promise<DcrSummary[]>;
  /** One day of several people: each one's report status and calls (who, when, remarks, the location check): the team board's input. */
  getDayActivity(userIds: string[], date: string): Promise<DayActivity[]>;
  /** One person's days of a range, one line per report that exists (the person page's Plans and Reports tabs). */
  getActivityRange(userId: string, range: { from: string; to: string }): Promise<DayActivity[]>;
  /** The services asked for these doctors by anyone, with their stage (`status`, `doneAt`), amount and requester: a manager's doctor lists. */
  listServicesForDoctors(doctorIds: string[]): Promise<DoctorServiceView[]>;
  /** The gifts for these doctors — Admin's and the employees' requests — by stage (`REQUESTED`, `PENDING` = not given yet, `DONE`, `REJECTED`), newest first: a manager's doctor lists. */
  listGiftsForDoctors(doctorIds: string[]): Promise<Array<{ id: string; doctorId: string; productName: string; amountPaise: number; status: 'REQUESTED' | 'PENDING' | 'DONE' | 'REJECTED'; origin: 'ADMIN' | 'EMPLOYEE'; allocatedAt: Date; completedAt: Date | null }>>;
}
