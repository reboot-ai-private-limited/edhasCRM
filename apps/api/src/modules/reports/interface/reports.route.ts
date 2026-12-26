import { Router } from 'express';
import { authenticate } from '@/shared/http/authenticate.middleware.js';
import { requireRole } from '@/shared/http/authorize.middleware.js';
import { scopeToFinancialYear } from '@/shared/http/financialYear.middleware.js';
import { openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';
import type { makeReportsControllers } from './reports.controller.js';
import { callPerformanceMissedQuerySchema, callPerformanceQuerySchema, userIdParamsSchema, myMonthQuerySchema, doctorVisitsQuerySchema, dcrCoverageQuerySchema, employeeSalesQuerySchema, secondarySheetQuerySchema, doctorSalesReportQuerySchema, employeeMonthQuerySchema, tourPlanQuerySchema, dcrYearQuerySchema, orderIdParamsSchema, ordersQuerySchema, salaryYearQuerySchema, salesDashboardQuerySchema, salesByProductQuerySchema, salesByDistributorQuerySchema, salesByEmployeeQuerySchema, teamOverviewQuerySchema, salesStatementQuerySchema, salesYearQuerySchema, stockQuerySchema, taDaDaysQuerySchema, taDaYearQuerySchema } from './reports.schemas.js';

const tags = ['Reports'];
const security = [{ bearerAuth: [] }];
openApiRegistry.registerPath({ method: 'get', path: '/api/reports/orders', tags, summary: 'Admin: a month of orders (by order date) with names and totals by status', security, request: { query: ordersQuerySchema }, responses: { 200: { description: 'The orders' } } });
openApiRegistry.registerPath({ method: 'get', path: '/api/reports/orders/{id}', tags, summary: 'Admin: one order in full, with product names', security, request: { params: orderIdParamsSchema }, responses: { 200: { description: 'The order' } } });

openApiRegistry.registerPath({ method: 'get', path: '/api/reports/sales', tags, summary: 'Admin: primary and secondary sales for each month of a financial year (the chart)', security, request: { query: salesYearQuerySchema }, responses: { 200: { description: 'Twelve months' } } });
openApiRegistry.registerPath({ method: 'get', path: '/api/reports/sales/statement', tags, summary: 'Admin: one month\'s stock and sales statement per distributor and product', security, request: { query: salesStatementQuerySchema }, responses: { 200: { description: 'The statement' } } });
openApiRegistry.registerPath({ method: 'get', path: '/api/reports/sales/by-product', tags, summary: 'Admin, Accountant, HR: sales, target and achievement per product for a month, quarter or year', security, request: { query: salesByProductQuerySchema }, responses: { 200: { description: 'One row per product' } } });
openApiRegistry.registerPath({ method: 'get', path: '/api/reports/sales/by-distributor', tags, summary: 'Admin, Accountant, HR: sales per distributor for a month, quarter or year', security, request: { query: salesByDistributorQuerySchema }, responses: { 200: { description: 'One row per distributor' } } });
openApiRegistry.registerPath({ method: 'get', path: '/api/reports/sales/by-employee', tags, summary: 'Admin, Accountant, HR (all) or a manager (their downline): target, primary and achievement per employee for a month, quarter or year', security, request: { query: salesByEmployeeQuerySchema }, responses: { 200: { description: 'One row per employee' } } });
openApiRegistry.registerPath({ method: 'get', path: '/api/reports/stock', tags, summary: 'Admin: a month\'s stock counts of distributors and chemists, with who has not counted and what does not add up', security, request: { query: stockQuerySchema }, responses: { 200: { description: 'The stock report' } } });

openApiRegistry.registerPath({ method: 'get', path: '/api/reports/ta-da', tags, summary: 'Admin: accepted TA, DA and reimbursements by month and employee for a financial year', security, request: { query: taDaYearQuerySchema }, responses: { 200: { description: 'The year' } } });
openApiRegistry.registerPath({ method: 'get', path: '/api/reports/ta-da/days', tags, summary: 'Admin: one employee\'s accepted expenses in a month, day by day', security, request: { query: taDaDaysQuerySchema }, responses: { 200: { description: 'The days' } } });

openApiRegistry.registerPath({ method: 'get', path: '/api/reports/dcr', tags, summary: 'Admin: reported days, calls, follow-ups, geofence results and late submissions by month and employee for a financial year', security, request: { query: dcrYearQuerySchema }, responses: { 200: { description: 'The year' } } });
openApiRegistry.registerPath({ method: 'get', path: '/api/reports/dcr/coverage', tags, summary: 'Admin: the doctors assigned to an employee that they did not call on in a month', security, request: { query: dcrCoverageQuerySchema }, responses: { 200: { description: 'The coverage' } } });

openApiRegistry.registerPath({ method: 'get', path: '/api/reports/salary', tags, summary: 'Admin: net pay by employee and month for a financial year, with month totals, employer contributions and the TA/DA cost', security, request: { query: salaryYearQuerySchema }, responses: { 200: { description: 'The year' } } });

openApiRegistry.registerPath({ method: 'get', path: '/api/reports/sales-dashboard', tags, summary: 'Admin, Accountant or HR (all field employees) or a manager (their downline): plan and daily-report compliance, TA, DA, target and achievement over a date range', security, request: { query: salesDashboardQuerySchema }, responses: { 200: { description: 'The dashboard' } } });

openApiRegistry.registerPath({ method: 'get', path: '/api/reports/team/overview', tags, summary: 'Manager (their downline) or Admin: one row per person for a month — working days, plan and daily-report compliance, calls and follow-ups, late and unconfirmed, attendance, TA, DA, target against what was entered', security, request: { query: teamOverviewQuerySchema }, responses: { 200: { description: 'OK' } } });
openApiRegistry.registerPath({ method: 'get', path: '/api/reports/tour-plan', tags, summary: 'Admin, Accountant, HR, the employee, or their manager: one employee\'s approved Tour Plan for a month (a row for every day), as an Excel workbook', security, request: { query: tourPlanQuerySchema }, responses: { 200: { description: 'The .xlsx workbook' } } });
openApiRegistry.registerPath({ method: 'get', path: '/api/reports/employee-monthly-work', tags, summary: 'Admin, Accountant, HR, the employee, or their manager: one employee\'s Monthly Work report (every day with its kind, plan, DCR, doctors, calls, orders and expenses), as an Excel workbook', security, request: { query: employeeMonthQuerySchema }, responses: { 200: { description: 'The .xlsx workbook' } } });
openApiRegistry.registerPath({ method: 'get', path: '/api/reports/doctor-sales', tags, summary: 'Doctor-wise sales of a month, a block an MR: the office reads everyone, a manager their team, an MR their own', security, request: { query: doctorSalesReportQuerySchema }, responses: { 200: { description: 'OK' } } });
openApiRegistry.registerPath({ method: 'get', path: '/api/reports/doctor-sales-sheet', tags, summary: 'The same as an Excel workbook, one sheet an MR', security, request: { query: doctorSalesReportQuerySchema }, responses: { 200: { description: 'The .xlsx workbook' } } });
openApiRegistry.registerPath({ method: 'get', path: '/api/reports/doctor-sales-history/{id}', tags, summary: 'Admin, Accountant or HR: one doctor\'s approved sales and cost over the financial year holding `month`', security, request: { query: doctorSalesReportQuerySchema }, responses: { 200: { description: 'OK' } } });
openApiRegistry.registerPath({ method: 'get', path: '/api/reports/secondary-sheet', tags, summary: 'Admin, Accountant, HR, the employee, or their manager: one employee\'s Secondary Sales performance sheet for a financial year, as an Excel workbook', security, request: { query: secondarySheetQuerySchema }, responses: { 200: { description: 'The .xlsx workbook' } } });
openApiRegistry.registerPath({ method: 'get', path: '/api/reports/employee-sales', tags, summary: 'Admin, Accountant, HR, the employee, or their manager: targets, primary and secondary by product over a run of months', security, request: { query: employeeSalesQuerySchema }, responses: { 200: { description: 'The employee\'s figures' } } });

openApiRegistry.registerPath({ method: 'get', path: '/api/reports/call-performance', tags, summary: 'Call average (calls per field working day) and coverage (doctors met, met as often as their frequency, visits made of those owed) per employee over whole months — Admin anyone, a field employee themself and their team', security, request: { query: callPerformanceQuerySchema }, responses: { 200: { description: 'One row per employee and totals' } } });
openApiRegistry.registerPath({ method: 'get', path: '/api/reports/call-performance/{userId}/missed', tags, summary: 'The doctors an employee (a manager: their team) holds that got no call in the period', security, request: { params: userIdParamsSchema, query: callPerformanceMissedQuerySchema }, responses: { 200: { description: 'The missed doctors' } } });
openApiRegistry.registerPath({ method: 'get', path: '/api/reports/doctor-visits', tags, summary: 'Admin (any employee), a manager (themself and their downline) or an employee (themself): each doctor\'s visit frequency against the calls made in a month, with missed calls', security, request: { query: doctorVisitsQuerySchema }, responses: { 200: { description: 'Quota, made and missed per employee and doctor' } } });

openApiRegistry.registerPath({ method: 'get', path: '/api/reports/me/ta-da', tags, summary: 'Employee: your own accepted TA, DA and reimbursements by month for a financial year', security, request: { query: taDaYearQuerySchema }, responses: { 200: { description: 'The year' } } });
openApiRegistry.registerPath({ method: 'get', path: '/api/reports/me/ta-da/days', tags, summary: 'Employee: your own accepted expenses in a month, day by day', security, request: { query: myMonthQuerySchema }, responses: { 200: { description: 'The days' } } });
openApiRegistry.registerPath({ method: 'get', path: '/api/reports/me/dcr', tags, summary: 'Employee: your own reported days, calls, follow-ups and geofence results by month for a financial year', security, request: { query: dcrYearQuerySchema }, responses: { 200: { description: 'The year' } } });
openApiRegistry.registerPath({ method: 'get', path: '/api/reports/me/dcr/coverage', tags, summary: 'Employee: the doctors assigned to you that you did not call on in a month', security, request: { query: myMonthQuerySchema }, responses: { 200: { description: 'The coverage' } } });

/** The org-wide reports are Admin only for now (sign-off K24) and read-only. */
export function buildReportsRouter(c: ReturnType<typeof makeReportsControllers>): Router {
  const router = Router();
  router.use(authenticate());
  // The one report a manager may open: the report itself limits a manager to their downline.
  router.get('/sales-dashboard', requireRole('ADMIN', 'ACCOUNTANT', 'HR', 'FIELD'), scopeToFinancialYear({ kind: 'date', from: 'from', to: 'to', fill: false }), validate({ query: salesDashboardQuerySchema }), c.salesDashboard);
  const salesWindow = scopeToFinancialYear({ kind: 'year', param: 'year' });
  router.get('/sales/by-product', requireRole('ADMIN', 'ACCOUNTANT', 'HR'), salesWindow, validate({ query: salesByProductQuerySchema }), c.salesByProduct);
  router.get('/sales/by-distributor', requireRole('ADMIN', 'ACCOUNTANT', 'HR'), salesWindow, validate({ query: salesByDistributorQuerySchema }), c.salesByDistributor);
  router.get('/sales/by-employee', requireRole('ADMIN', 'ACCOUNTANT', 'HR', 'FIELD'), salesWindow, validate({ query: salesByEmployeeQuerySchema }), c.salesByEmployee);
  router.get('/team/overview', requireRole('ADMIN', 'FIELD'), scopeToFinancialYear({ kind: 'month', from: 'fromMonth', to: 'toMonth', fill: false, single: 'month' }), validate({ query: teamOverviewQuerySchema }), c.teamOverview);
  router.get('/tour-plan', requireRole('ADMIN', 'ACCOUNTANT', 'HR', 'FIELD'), validate({ query: tourPlanQuerySchema }), c.tourPlanSheet);
  router.get('/employee-monthly-work', requireRole('ADMIN', 'ACCOUNTANT', 'HR', 'FIELD'), validate({ query: employeeMonthQuerySchema }), c.monthlyWorkSheet);
  const doctorRoles = requireRole('ADMIN', 'ACCOUNTANT', 'HR', 'FIELD');
  router.get('/doctor-sales', doctorRoles, validate({ query: doctorSalesReportQuerySchema }), c.doctorSales);
  router.get('/doctor-sales-sheet', doctorRoles, validate({ query: doctorSalesReportQuerySchema }), c.doctorSalesSheet);
  router.get('/doctor-sales-history/:id', requireRole('ADMIN', 'ACCOUNTANT', 'HR'), validate({ query: doctorSalesReportQuerySchema }), c.doctorSalesHistory);
  router.get('/secondary-sheet', requireRole('ADMIN', 'ACCOUNTANT', 'HR', 'FIELD'), validate({ query: secondarySheetQuerySchema }), c.secondarySheet);
  router.get('/employee-sales', requireRole('ADMIN', 'ACCOUNTANT', 'HR', 'FIELD'), scopeToFinancialYear({ kind: 'month', from: 'from', to: 'to', fill: false }), validate({ query: employeeSalesQuerySchema }), c.employeeSales);
  router.get('/call-performance', requireRole('ADMIN', 'FIELD'), scopeToFinancialYear({ kind: 'month', from: 'fromMonth', to: 'toMonth', fill: false }), validate({ query: callPerformanceQuerySchema }), c.callPerformance);
  router.get('/call-performance/:userId/missed', requireRole('ADMIN', 'FIELD'), scopeToFinancialYear({ kind: 'month', from: 'fromMonth', to: 'toMonth', fill: false }), validate({ params: userIdParamsSchema, query: callPerformanceMissedQuerySchema }), c.callPerformanceMissed);
  router.get('/doctor-visits', requireRole('ADMIN', 'FIELD'), scopeToFinancialYear({ kind: 'month', from: 'fromMonth', to: 'toMonth', fill: false, single: 'month' }), validate({ query: doctorVisitsQuerySchema }), c.doctorVisits);
  // The employee's own reports: always the signed-in user's figures; no userId is read.
  router.get('/me/ta-da', requireRole('FIELD'), scopeToFinancialYear({ kind: 'year', param: 'year' }), validate({ query: taDaYearQuerySchema }), c.myTaDaYear);
  router.get('/me/ta-da/days', requireRole('FIELD'), scopeToFinancialYear({ kind: 'month', from: 'fromMonth', to: 'toMonth', fill: false, single: 'month' }), validate({ query: myMonthQuerySchema }), c.myTaDaDays);
  router.get('/me/dcr', requireRole('FIELD'), scopeToFinancialYear({ kind: 'year', param: 'year' }), validate({ query: dcrYearQuerySchema }), c.myDcrYear);
  router.get('/me/dcr/coverage', requireRole('FIELD'), scopeToFinancialYear({ kind: 'month', from: 'fromMonth', to: 'toMonth', fill: false, single: 'month' }), validate({ query: myMonthQuerySchema }), c.myDcrCoverage);
  // The orders list and one order: Admin, and the Accountant, who marks them done from the same screen.
  router.get('/orders', requireRole('ADMIN', 'ACCOUNTANT'), scopeToFinancialYear({ kind: 'month', from: 'fromMonth', to: 'toMonth', fill: false, single: 'month' }), validate({ query: ordersQuerySchema }), c.orders);
  router.get('/orders/:id', requireRole('ADMIN', 'ACCOUNTANT'), validate({ params: orderIdParamsSchema }), c.order);
  router.use(requireRole('ADMIN'));
  router.get('/sales', scopeToFinancialYear({ kind: 'year', param: 'year' }), validate({ query: salesYearQuerySchema }), c.salesYear);
  router.get('/sales/statement', scopeToFinancialYear({ kind: 'month', from: 'fromMonth', to: 'toMonth', fill: false, single: 'month' }), validate({ query: salesStatementQuerySchema }), c.salesStatement);
  router.get('/stock', scopeToFinancialYear({ kind: 'month', from: 'fromMonth', to: 'toMonth', fill: false, single: 'month' }), validate({ query: stockQuerySchema }), c.stock);
  router.get('/ta-da', scopeToFinancialYear({ kind: 'year', param: 'year' }), validate({ query: taDaYearQuerySchema }), c.taDaYear);
  router.get('/ta-da/days', scopeToFinancialYear({ kind: 'month', from: 'fromMonth', to: 'toMonth', fill: false, single: 'month' }), validate({ query: taDaDaysQuerySchema }), c.taDaDays);
  router.get('/dcr', scopeToFinancialYear({ kind: 'year', param: 'year' }), validate({ query: dcrYearQuerySchema }), c.dcrYear);
  router.get('/dcr/coverage', scopeToFinancialYear({ kind: 'month', from: 'fromMonth', to: 'toMonth', fill: false, single: 'month' }), validate({ query: dcrCoverageQuerySchema }), c.dcrCoverage);
  router.get('/salary', scopeToFinancialYear({ kind: 'year', param: 'year' }), validate({ query: salaryYearQuerySchema }), c.salaryYear);
  return router;
}
