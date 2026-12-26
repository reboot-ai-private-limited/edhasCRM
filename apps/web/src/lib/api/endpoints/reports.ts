import type { DoctorSalesHistoryDto, DoctorSalesReportDto } from '@edhas/contracts';
import type { CallPerformanceReportDto, MissedDoctorDto } from '@edhas/contracts';
import type { SalesByDistributorDto, SalesByEmployeeDto, SalesByProductDto, OrdersReportDto, ReportOrderDetailDto, SalesStatementDto, SalesYearReportDto, StockReportDto, TaDaDaysDto, TaDaYearReportDto, DcrCoverageDto, DcrYearReportDto, SalaryYearReportDto, SalesDashboardDto, EmployeeSalesReportDto, DoctorVisitsReportDto } from '@edhas/contracts';
import { request, requestFile } from '../client';

export interface OrdersReportQuery {
  /** `YYYY-MM`, inside the financial year in view. */
  month: string;
  type?: 'DISTRIBUTOR' | 'CHEMIST' | undefined;
  status?: 'PLACED' | 'DONE' | 'CANCELLED' | undefined;
  mrId?: string | undefined;
}

export interface SalesDashboardQuery {
  /** `YYYY-MM-DD`. */
  from: string;
  to: string;
  search?: string | undefined;
  page: number;
  pageSize: number;
}

export interface EmployeeSalesQuery {
  userId: string;
  /** `YYYY-MM`, both ends inclusive. */
  from: string;
  to: string;
}

export interface SalesWindowQuery {
  /** The financial year it starts in. */
  year: number;
  period: 'month' | 'quarter' | 'year';
  month?: string | undefined;
  quarter?: number | undefined;
}

export const reportsApi = {
  salesByProduct: (token: string, query: SalesWindowQuery & { distributorId?: string | undefined }, signal?: AbortSignal) => request<SalesByProductDto>('/reports/sales/by-product', { token, query: { ...query }, signal }),
  salesByDistributor: (token: string, query: SalesWindowQuery & { productId?: string | undefined }, signal?: AbortSignal) => request<SalesByDistributorDto>('/reports/sales/by-distributor', { token, query: { ...query }, signal }),
  salesByEmployee: (token: string, query: SalesWindowQuery & { search?: string | undefined }, signal?: AbortSignal) => request<SalesByEmployeeDto>('/reports/sales/by-employee', { token, query: { ...query }, signal }),
  /** Admin, the employee, or their manager: targets, primary and secondary by product over a run of months. */
  employeeSales: (token: string, query: EmployeeSalesQuery, signal?: AbortSignal) => request<EmployeeSalesReportDto>('/reports/employee-sales', { token, query: { ...query }, signal }),
  /** Admin, or a manager over their downline: the field force over a date range, one page of employees plus the totals of all of them. */
  doctorSales: (token: string, query: { month: string }, signal?: AbortSignal) => request<DoctorSalesReportDto>('/reports/doctor-sales', { token, query: { ...query }, signal }),
  doctorSalesSheet: (token: string, query: { month: string; userId?: string | undefined }, signal?: AbortSignal) => requestFile('/reports/doctor-sales-sheet', { token, query: { ...query }, signal }),
  doctorSalesHistory: (token: string, doctorId: string, query: { month: string }, signal?: AbortSignal) => request<DoctorSalesHistoryDto>(`/reports/doctor-sales-history/${doctorId}`, { token, query: { ...query }, signal }),
  /** One employee's Secondary Sales performance sheet (Excel) for a financial year (the start year; the current one when left out). */
  secondarySheet: (token: string, query: { userId: string; year?: number | undefined }, signal?: AbortSignal) => requestFile('/reports/secondary-sheet', { token, query: { ...query }, signal }),
  /** One employee's approved Tour Plan (Excel) for a month, a row for every day: the same file the phone downloads. */
  tourPlan: (token: string, query: { userId: string; month: string }, signal?: AbortSignal) => requestFile('/reports/tour-plan', { token, query: { ...query }, signal }),
  /** One employee's Monthly Work report (Excel) for a month: every day with its plan, DCR, doctors, calls, orders and expenses. */
  employeeMonthlyWork: (token: string, query: { userId: string; month: string }, signal?: AbortSignal) => requestFile('/reports/employee-monthly-work', { token, query: { ...query }, signal }),
  salesDashboard: (token: string, query: SalesDashboardQuery, signal?: AbortSignal) => request<SalesDashboardDto>('/reports/sales-dashboard', { token, query: { ...query }, signal }),

  /** Admin only. A month of orders by order date, with names and totals by status. */
  orders: (token: string, query: OrdersReportQuery, signal?: AbortSignal) => request<OrdersReportDto>('/reports/orders', { token, query: { ...query }, signal }),
  order: (token: string, id: string, signal?: AbortSignal) => request<ReportOrderDetailDto>(`/reports/orders/${id}`, { token, signal }),

  /** The twelve months of a financial year (the year it starts in): primary and secondary for the chart. */
  salesYear: (token: string, query: { year: number; distributorId?: string | undefined; productId?: string | undefined }, signal?: AbortSignal) =>
    request<SalesYearReportDto>('/reports/sales', { token, query: { ...query }, signal }),
  /** One month's stock and sales statement per distributor and product. */
  salesStatement: (token: string, query: { month: string; distributorId?: string | undefined; productId?: string | undefined }, signal?: AbortSignal) =>
    request<SalesStatementDto>('/reports/sales/statement', { token, query: { ...query }, signal }),
  stock: (token: string, query: { month: string }, signal?: AbortSignal) => request<StockReportDto>('/reports/stock', { token, query: { ...query }, signal }),

  /** Accepted TA, DA and reimbursements by month and employee for a financial year (the year it starts in). */
  taDaYear: (token: string, query: { year: number }, signal?: AbortSignal) => request<TaDaYearReportDto>('/reports/ta-da', { token, query: { ...query }, signal }),
  /** One employee's accepted expenses in a month, day by day. */
  taDaDays: (token: string, query: { userId: string; month: string }, signal?: AbortSignal) => request<TaDaDaysDto>('/reports/ta-da/days', { token, query: { ...query }, signal }),

  /** Reported days, calls, follow-ups, geofence results and late submissions by month and employee for a financial year. */
  dcrYear: (token: string, query: { year: number }, signal?: AbortSignal) => request<DcrYearReportDto>('/reports/dcr', { token, query: { ...query }, signal }),
  /** The doctors assigned to an employee and which of them they called on in a month. */
  dcrCoverage: (token: string, query: { userId: string; month: string }, signal?: AbortSignal) => request<DcrCoverageDto>('/reports/dcr/coverage', { token, query: { ...query }, signal }),

  /** Each doctor's visit frequency against the calls made in a month, per employee. Omit `userId` for everyone you may see. */
  doctorVisits: (token: string, query: { month: string; userId?: string | undefined }, signal?: AbortSignal) => request<DoctorVisitsReportDto>('/reports/doctor-visits', { token, query: { ...query }, signal }),
  /** Call average and coverage per employee over whole months (2026-11-27). */
  callPerformance: (token: string, query: CallPerformanceQuery, signal?: AbortSignal) => request<CallPerformanceReportDto>('/reports/call-performance', { token, query: { ...query }, signal }),
  callPerformanceMissed: (token: string, userId: string, query: { fromMonth: string; toMonth: string }, signal?: AbortSignal) =>
    request<MissedDoctorDto[]>(`/reports/call-performance/${userId}/missed`, { token, query: { ...query }, signal }),

  /** Net pay by employee and month, month totals and the TA/DA cost for a financial year. */
  salaryYear: (token: string, query: { year: number }, signal?: AbortSignal) => request<SalaryYearReportDto>('/reports/salary', { token, query: { ...query }, signal }),
};

export interface CallPerformanceQuery {
  fromMonth: string;
  toMonth: string;
  zoneId?: string | undefined;
  hqId?: string | undefined;
  managerId?: string | undefined;
}
