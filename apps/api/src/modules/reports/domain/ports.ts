import type { DayPlaces } from '@/shared/pay/placeDay.js';
import type { DiscountDto } from '@edhas/contracts';
/** Reports' narrow views of the modules below it; their public contracts satisfy these structurally. */
export interface OrderRecord {
  id: string;
  userId: string;
  outlet: { type: 'CHEMIST' | 'DISTRIBUTOR'; id: string };
  orderDate: string;
  status: 'PLACED' | 'DONE' | 'CANCELLED';
  totalAmountPaise: number;
  suppliedAmountPaise?: number | null;
  invoiceNumber?: string | null;
  originalItems?: Array<{ productId: string; quantity: number; unitPricePaise: number }> | null;
  originalTotalAmountPaise?: number | null;
  discount?: DiscountDto | null;
  orderDiscountPaise?: number;
  remarks: string | null;
  items: Array<{ productId: string; quantity: number; unitPricePaise: number; amountPaise: number; suppliedQty?: number | null; freeQty?: number; discount?: DiscountDto | null; netAmountPaise?: number }>;
  completedBy: string | null;
  completedAt: Date | null;
}

export interface StockRow {
  outlet: { type: 'CHEMIST' | 'DISTRIBUTOR'; id: string };
  productId: string;
  month: string;
  openingQty: number;
  closingQty: number;
  /** Who an approved count counts toward, fixed at approval; absent or empty on older rows (the distributor's current assignees then). */
  creditedUserIds?: string[] | undefined;
}

export interface OrderSumRow {
  month: string;
  distributorId: string;
  productId: string;
  status: 'DONE' | 'PLACED';
  quantity: number;
  amountPaise: number;
}

/** Admin's statement line for a distributor's product in a month (Sales' `StockStatement`). */
export interface StatementRow {
  distributorId: string;
  productId: string;
  month: string;
  openingQty: number;
  secondaryQty: number | null;
  adjustmentQty: number;
}

/** The Sales Report's extra read: kept apart from `SalesPort` so the other reports' fakes stay small. */
export interface StatementsPort {
  /** Admin's monthly statements over a range of months (`YYYY-MM`, both inclusive). */
  listStatements(filter: { fromMonth: string; toMonth: string; distributorId?: string; productId?: string }): Promise<StatementRow[]>;
}

/** An MR's approved secondary stock row: the issued units are that MR's own secondary, credited to them alone. */
export interface SecondaryLinesPort {
  listSecondaryLines(filter: { fromMonth: string; toMonth: string; userIds?: string[]; distributorId?: string; productId?: string }): Promise<Array<{ userId: string; distributorId: string; productId: string; month: string; openingQty: number; primaryQty: number; issuedQty: number }>>;
}

/** Managers' month snapshots (their team's approved secondary sales, saved when approved); approved only unless `statuses` says otherwise. */
export interface SecondaryRollupsPort {
  listSecondaryRollups(filter: { fromMonth: string; toMonth: string; userIds?: string[]; statuses?: Array<'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED'> }): Promise<Array<{ userId: string; month: string; status: 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED'; lines: Array<{ distributorId: string; productId: string; openingQty: number; primaryQty: number; issuedQty: number }> }>>;
}

export interface SalesPort {
  sumDistributorOrders(filter: { from: string; to: string; distributorId?: string; productId?: string }): Promise<OrderSumRow[]>;
  listStockRange(filter: { fromMonth: string; toMonth: string; outletType: 'CHEMIST' | 'DISTRIBUTOR'; outletId?: string; productId?: string }): Promise<StockRow[]>;
  listOrders(filter: { from?: string; to?: string; status?: 'PLACED' | 'DONE' | 'CANCELLED'; userId?: string; limit?: number }): Promise<OrderRecord[]>;
  getOrder(orderId: string): Promise<OrderRecord | null>;
}

export interface MasterPort {
  /** The doctors an employee covers now: those the employee is assigned and can see. */
  listAssignedDoctors(userId: string): Promise<Array<{ id: string; name: string; specialty: string; visitFrequency?: number | null }>>;
  /** Many people at once, each doctor with who holds it (2026-11-27); optional so fakes need not add it. */
  listAssignedDoctorsForUsers?(userIds: string[]): Promise<Array<{ id: string; name: string; specialty: string; visitFrequency?: number | null; assignedUserId: string }>>;
  listActiveOutlets(): Promise<{ distributors: Array<{ id: string; name: string }>; chemists: Array<{ id: string; name: string }> }>;
  /** Every active distributor with the field employees it is handed to: whose achievement its secondary counts toward. */
  listDistributorAssignees(): Promise<Array<{ id: string; assignedUserIds: string[] }>>;
  listNames(query: { distributorIds?: string[]; chemistIds?: string[]; productIds?: string[] }): Promise<{
    distributors: Array<{ id: string; name: string }>;
    chemists: Array<{ id: string; name: string }>;
    products: Array<{ id: string; name: string; sku: string; ptrPaise: number | null; ptsPaise?: number | null }>;
  }>;
}

/** Who a person reports to: the nearest manager first, then everyone above. Empty for someone with no manager. */
export interface ManagerNamePort {
  getManagerChain(userId: string): Promise<Array<{ name: string }>>;
}

export interface IdentityPort {
  getUserSummaries(userIds: string[]): Promise<Array<{ id: string; name: string; employeeCode: string }>>;
}

/** The Sales Dashboard's views of Identity and Field Activity, kept apart so the other reports' fakes stay small. */
export interface FieldRosterPort {
  /** Active FIELD employees (never office staff), or only those among `onlyIds`, by name. */
  listFieldEmployees(onlyIds?: string[]): Promise<Array<{ id: string; employeeCode: string; name: string; designation: string | null; hqId: string | null; zoneId: string | null }>>;
  /** Everyone below a manager, at any depth. */
  getDownline(managerId: string): Promise<Array<{ id: string; depth?: number }>>;
}

/** Identity's designation levels — what tells an MR (1) from a manager (above 1) when a manager's figures are summed over their MRs. */
export interface DesignationLevelsPort {
  /** Designation level (MR 1 … NSM 5) of each user; users without one are left out. */
  getDesignationLevels(userIds: string[]): Promise<Array<{ userId: string; level: number }>>;
}

export interface FieldDaysPort {
  summarizeTaDaByUser(range: { from: string; to: string }): Promise<Array<{ userId: string; taPaise: number; daPaise: number }>>;
  /** This user's reports in the range, each with its status (`DRAFT` until submitted). */
  getDcrSummary(userId: string, range: { from: string; to: string }): Promise<Array<{ reportDate: string; status: string }>>;
}

export interface PlanningPort {
  listDailyPlanDays(userId: string, from: string, to: string): Promise<Array<{ date: string; status: string; routeIds: string[]; places?: DayPlaces | null }>>;
}

/** Planning's view of which doctors were planned and missed in a month. */
export interface PlannedDoctorsPort {
  listPlannedDoctors(userId: string, planMonth: string): Promise<Array<{ doctorId: string; plannedDays: number }>>;
}

export interface AttendancePort {
  getMonth(userId: string, month: string): Promise<{ days: Array<{ date: string; status: string }> }>;
}

export interface MarketingPort {
  /** The general targets of these users touching `fromMonth`–`toMonth`, each with its share inside that range. */
  listTargetShares(userIds: string[], fromMonth: string, toMonth: string): Promise<Array<{ id: string; userId: string; productId: string | null; fromMonth: string; toMonth: string; amountPaise: number; qty: number | null; sharePaise: number; shareQty: number | null }>>;
}

/** Sales' employee figures: Done distributor orders per employee, and what employees entered. Kept apart so the other reports' fakes stay small. */
export interface EmployeeSalesPort {
  sumUserOrders(filter: { from: string; to: string; userIds?: string[]; productId?: string }): Promise<Array<{ userId: string; distributorId?: string; productId: string; month: string; quantity: number; amountPaise: number }>>;
  listEmployeeSales(filter: { fromMonth: string; toMonth: string; userIds?: string[]; productId?: string }): Promise<Array<{ userId: string; productId: string; month: string; secondaryQty: number | null; adjustmentQty: number }>>;
}

export interface ExpenseMonthRow {
  userId: string;
  month: string;
  taPaise: number;
  daPaise: number;
  reimbursementPaise: number;
  paidPaise: number;
  unpaidPaise: number;
  flaggedRows: number;
}

export interface ExpenseRecord {
  id: string;
  userId: string;
  reportDate: string;
  routeId: string | null;
  type: 'TA' | 'DA' | 'OTHER' | 'TRAVEL' | 'MEAL' | 'MISC';
  source: 'AUTO' | 'MANUAL';
  amountPaise: number;
  remarks: string | null;
  paymentStatus: 'UNPAID' | 'PAID' | 'CANCELLED';
  distanceFlag: boolean;
  paidAt: Date | null;
}

export interface FieldActivityPort {
  summarizeDcrs(range: { from: string; to: string }): Promise<DcrMonthRow[]>;
  listCalledDoctorIds(userId: string, range: { from: string; to: string }): Promise<string[]>;
  summarizeExpenses(range: { from: string; to: string }): Promise<ExpenseMonthRow[]>;
  listAcceptedExpenses(filter: { from: string; to: string; userId?: string; limit?: number }): Promise<ExpenseRecord[]>;
}

/** The visit-frequency report's read, kept apart so the other reports' fakes stay small. */
export interface DoctorCallsPort {
  /** Calls per Doctor in the reported days of a range, by any employee. */
  countDoctorCalls(range: { from: string; to: string }): Promise<Array<{ doctorId: string; count: number }>>;
}

export interface TerritoryPort {
  getRoute(routeId: string): Promise<{ id: string; name: string; routeType?: string } | null>;
  /** Many routes at once (2026-11-27); optional so fakes of older reports need not add it. */
  getRoutes?(routeIds: string[]): Promise<Array<{ id: string; name: string }>>;
  /** A place's name and type (2026-11-26), or `null`. Optional so fakes of older reports need not add it. */
  getPlace?(placeId: string): Promise<{ id: string; name: string; type: string } | null>;
}

export interface ZoneNamePort {
  getZone(zoneId: string): Promise<{ id: string; name: string } | null>;
}

export interface DcrMonthRow {
  userId: string;
  month: string;
  reportedDays: number;
  lateDays: number;
  doctorCalls: number;
  chemistCalls: number;
  followups: number;
  geofence: { pass: number; fail: number; unverified: number; override: number };
  notInPlan: number;
  followupsNotInPlan: number;
  offRouteCalls: number;
}

export interface PayrollReportRow {
  runId: string;
  userId: string;
  month: string;
  status: 'DRAFT' | 'FINALIZED';
  baseSalaryPaise: number;
  leaveDeductionPaise: number;
  absentDeductionPaise: number;
  netPayablePaise: number;
  employerContributionPaise: number;
}

export interface PayrollPort {
  listRunsForReport(range: { fromMonth: string; toMonth: string }): Promise<PayrollReportRow[]>;
}

/** Planning's reads for one person's month of daily work: the Daily Plans (routes, doctors, work with), the Tour Plan's days, and the doctors' days planned. */
export interface DailyWorkPlanningPort {
  listDailyPlanDays(userId: string, from: string, to: string): Promise<Array<{ date: string; status: string; workingType: string; routeIds: string[]; workWith: string[]; doctorIds: string[]; remarks: string | null; changedFromMonthly: boolean; places?: DayPlaces | null }>>;
  listMonthlyPlanDays(userId: string, planMonth: string): Promise<Array<{ date: string; workingType: string; dayKind: string; routeIds: string[]; places?: DayPlaces | null }>>;
  listPlannedDoctors(userId: string, planMonth: string): Promise<Array<{ doctorId: string; plannedDays: number }>>;
}

/** Planning's read of one person's Tour Plan for the Tour Plan Excel: its status, every entry, and the month's weekly offs and holidays. `null` with no Plan. */
export interface TourPlanExportPort {
  readTourPlanForExport(userId: string, planMonth: string): Promise<{
    status: string;
    entries: Array<{ date: string; workingType: string; dayKind: string; routeIds: string[]; fromPlaceId?: string | null; toPlaceId?: string | null; workAt?: 'FROM' | 'TO' | null; returnDay?: boolean | null; workWith: string[]; remarks: string | null; returnDate: string | null }>;
    offDays: Array<{ date: string; reason: 'WEEKLY_OFF' | 'HOLIDAY'; name: string | null }>;
    /** The person's leave days in the month still in play (2026-11-30). Optional so an older binding still type-checks. */
    leaveDays?: Array<{ date: string; leaveType: string | null; status: 'WAITING' | 'APPROVED' }>;
  } | null>;
}

/** Field Activity's read of one person's days: each report's status and its calls. */
export interface DailyWorkActivityPort {
  getActivityRange(userId: string, range: { from: string; to: string }): Promise<Array<{ date: string; reportStatus: string | null; doctorCalls: Array<{ doctorId: string; geofence: string }>; chemistCalls: unknown[]; followups: number }>>;
}

/** Names for doctors in one query; one that is not there is left out. */
export interface DoctorNamesPort {
  getDoctorNames(doctorIds: string[]): Promise<Array<{ id: string; name: string }>>;
}

/** Field Activity's read of one person's expense month, as the person sees it (state, paid, each day's TA, DA and other claims). */
export interface ExpenseStatementPort {
  getExpenseStatement(userId: string, month: string): Promise<{ status: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED'; paidPaise: number; totals: { taPaise: number; daPaise: number; otherPaise: number; totalPaise: number }; days: Array<{ date: string; taPaise: number; daPaise: number; otherPaise: number; totalPaise: number; others: Array<{ amountPaise: number; remarks: string | null }> }> }>;
}

/** HR's read of a person's leave days, each with whether it is paid: what makes a day Paid or Unpaid leave in the Monthly Work report. */
export interface LeaveDaysPort {
  listLeaveDays(userId: string, from: string, to: string): Promise<Array<{ date: string; portion: number; paid: boolean }>>;
}

/**
 * An employee's working days (2026-11-28), for the call average: today in the business day, their weekly off and holidays, their
 * approved leave (a half day is 0.5), and the day they joined. Built in the container from HR, Identity and Config.
 */
export interface WorkingCalendarPort {
  today(): Promise<string>;
  offDates(userId: string, from: string, to: string): Promise<string[]>;
  leaveDays(userId: string, from: string, to: string): Promise<Array<{ date: string; portion: number }>>;
  /** `YYYY-MM-DD`, or null when not recorded. */
  joinedOn(userId: string): Promise<string | null>;
}

/** Call average and coverage (2026-11-27): Field Activity's counted daily reports with their calls, and each employee's calls per Doctor. */
export interface CallFiguresPort {
  callFigures(
    range: { from: string; to: string },
    userIds?: string[],
  ): Promise<{ days: Array<{ userId: string; date: string; doctorCalls: number; chemistCalls: number }>; doctorCalls: Array<{ userId: string; doctorId: string; count: number }> }>;
}

/** The working type of each planned day: which counted daily reports are field days. */
export interface DayTypesPort {
  listDailyPlanDays(userId: string, from: string, to: string): Promise<Array<{ date: string; workingType: string }>>;
  /** Many people at once (2026-11-27); optional so fakes need not add it. */
  listDailyPlanDaysForUsers?(userIds: string[], from: string, to: string): Promise<Array<{ userId: string; days: Array<{ date: string; workingType: string }> }>>;
}

/** The doctors an employee holds, with what the missed-doctors list shows. */
export interface HeldDoctorsPort {
  listAssignedDoctors(userId: string): Promise<Array<{ id: string; name: string; specialty: string; address?: string; placeId?: string | null; visitFrequency?: number | null }>>;
  /** Many people at once, each doctor with who holds it (2026-11-27); optional so fakes need not add it. */
  listAssignedDoctorsForUsers?(userIds: string[]): Promise<Array<{ id: string; name: string; specialty: string; address?: string; placeId?: string | null; visitFrequency?: number | null; assignedUserId: string }>>;
}

/** Place names for the missed-doctors list. */
export interface PlaceNamesPort {
  getPlaces(placeIds: string[]): Promise<Array<{ id: string; name: string }>>;
}
