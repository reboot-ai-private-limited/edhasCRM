import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import type { FinancialYearRule } from './shared/http/financialYear.middleware.js';

/**
 * The guard for the financial-year toggle (docs/hld/09): every GET route in the API is listed here as one of
 *   scoped   — returns dated business records and carries `scopeToFinancialYear(...)`, so a past-year view cannot leak
 *              another year into it;
 *   by-id    — one record opened by an id that only comes from a scoped list (decision-log 2026-09-30);
 *   timeless — data that does not change with the year (masters, config, catalogues) or is not in the toggle's scope.
 * A new GET route fails this test until it is classified — which is the moment to decide whether it needs a scope.
 */
type Layer = { route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: { financialYearRule?: FinancialYearRule } }> }; name?: string; handle?: { stack?: Layer[] }; regexp?: { source: string; fast_slash?: boolean } };

function mountOf(layer: Layer): string {
  if (layer.regexp?.fast_slash) return '';
  return (layer.regexp?.source ?? '').replace(/^\^/, '').replace(/\\\/\?\(\?=\\\/\|\$\)$/, '').replace(/\\\//g, '/');
}
function collect(stack: Layer[], prefix = ''): Array<{ path: string; rule: FinancialYearRule | undefined }> {
  const out: Array<{ path: string; rule: FinancialYearRule | undefined }> = [];
  for (const layer of stack) {
    if (layer.route) {
      if (layer.route.methods.get) out.push({ path: (prefix + layer.route.path).replace(/(.)\/$/, '$1'), rule: layer.route.stack.map((l) => l.handle.financialYearRule).find(Boolean) });
    } else if (layer.name === 'router' && layer.handle?.stack) {
      out.push(...collect(layer.handle.stack, prefix + mountOf(layer)));
    }
  }
  return out;
}

const SCOPED = [
  '/api/field-activity/dcr',
  '/api/field-activity/dcr/team',
  '/api/field-activity/expenses',
  '/api/field-activity/expense-payouts',
  '/api/field-activity/expense-months',
  '/api/field-activity/expense-months/overview',
  '/api/field-activity/expense-months/review',
  '/api/planning/daily',
  '/api/planning/monthly',
  '/api/hr/leaves/me',
  '/api/hr/leaves',
  '/api/hr/leave-balances/me',
  '/api/hr/leave-balances/:userId',
  '/api/sales/orders',
  '/api/sales/invoices',
  '/api/finance/purchases',
  '/api/finance/expenses',
  '/api/finance/company',
  '/api/incentives/eligible',
  '/api/incentives/records',
  '/api/finance/report',
  '/api/sales/distributor-payments',
  '/api/sales/distributor-payments/totals',
  '/api/sales/distributor-statement',
  '/api/sales/secondary-report',
  '/api/sales/doctor-sales',
  '/api/sales/doctor-sales/team',
  '/api/sales/doctor-sales/impact',
  '/api/sales/doctor-sales/sheet',
  '/api/sales/secondary-rollup',
  '/api/sales/secondary-stock',
  '/api/sales/stock-counts/impact',
  '/api/reports/employee-sales',
  '/api/payroll',
  '/api/payroll/overview',
  '/api/payroll/warnings',
  '/api/payroll/paid-totals',
  '/api/payroll/me',
  '/api/attendance/month',
  '/api/attendance/payroll-calendar',
  '/api/reports/orders',
  '/api/reports/sales',
  '/api/reports/sales/statement',
  '/api/reports/sales/by-product',
  '/api/reports/sales/by-distributor',
  '/api/reports/sales/by-employee',
  '/api/reports/stock',
  '/api/reports/ta-da',
  '/api/reports/ta-da/days',
  '/api/reports/dcr',
  '/api/reports/dcr/coverage',
  '/api/reports/doctor-visits',
  '/api/reports/call-performance',
  '/api/reports/call-performance/:userId/missed',
  '/api/reports/me/ta-da',
  '/api/reports/me/ta-da/days',
  '/api/reports/me/dcr',
  '/api/reports/me/dcr/coverage',
  '/api/reports/salary',
  '/api/reports/sales-dashboard',
  '/api/reports/team/overview',
  '/api/approvals/inbox',
  '/api/approvals/all',
  '/api/approvals/team',
  '/api/approvals/mine',
];
const BY_ID = [
  '/api/field-activity/expense-months/:id',
  '/api/field-activity/dcr/:id',
  '/api/planning/daily/:id',
  '/api/field-activity/doctor-services/:id',
  '/api/planning/monthly/:id',
  '/api/planning/monthly/:id/routes',
  '/api/planning/users/:userId/monthly/:month', // one named month of one employee's plan: a single record, found by who and when
  '/api/hr/leaves/:id',
  '/api/sales/orders/:id',
  '/api/sales/invoices/:id',
  '/api/finance/purchases/:id',
  '/api/finance/invoice-profit/:id',
  '/api/reports/orders/:id',
  '/api/payroll/:id',
  '/api/approvals/:id',
  '/api/inbox/messages/:id/recipients', // one mail's recipients (2026-11-27)
];
const TIMELESS = [
  '/api/incentives/slabs', // a rule, not a dated record
  '/api/incentives/mine', // the employee's own incentives, all years
  '/api/finance/batches', // every batch ever bought, whatever the year in view
  '/api/finance/suppliers', // the supplier master, not a dated record
  '/api/finance/purchase-defaults', // settings a new purchase starts with
  '/api/planning/daily/team-suggest', // one named day's suggestion for a manager; the day is chosen by the caller
  '/api/planning/daily/route-options', // one named day's people and doctors for the chosen routes
  '/api/planning/daily/work-with-options', // one named day's team approved at the same place, for a manager (2026-11-27)
  '/api/planning/team-routes', // who holds which route now, not a dated record
  '/api/field-activity/expense-months/history', // the last twelve months, across a year end
  '/api/config', // system settings: global, not a dated record
  '/api/config/public',
  '/api/field-activity/expense-grants', // standing late-expense exceptions, not dated records
  '/api/field-activity/sample-requests/mine', // an account, not a dated report: what was asked for, credited and given, all time
  '/api/field-activity/sample-requests',
  '/api/field-activity/sample-account',
  '/api/documents', // a library, not a dated record: the same whichever year is being looked at
  '/api/config/financial-year', // closing a year is an Admin action on the system, not a dated report
  // Operational and master data — the same whichever year is being looked at.
  '/api/health',
  '/api/identity/auth/me',
  '/api/identity/work-with', // who can be named on a plan — current staff, not a dated record
  '/api/identity/work-with/directory', // active field employees by name, for the Accountant's pickers — not a dated record
  '/api/sales/distributor-payments/balances', // all-time dues of every distributor, whatever the year in view
  '/api/sales/distributor-payments/outstanding', // what all distributors owe together, all time
  '/api/identity/devices/pending',
  '/api/identity/users/:id/devices',
  '/api/identity/users',
  '/api/identity/users/:id',
  '/api/identity/users/:id/reporting', // an employee's managers and team now, not a dated record
  '/api/identity/users/:id/deactivation', // what deactivating would release now
  '/api/identity/org/children', // one level of the reporting tree now, not a dated record
  '/api/identity/roles',
  '/api/identity/designations',
  '/api/identity/pay-bands',
  '/api/identity/pay-components',
  '/api/identity/users/:id/ctc', // an employee's CTC revisions, a master record with its own effective months
  '/api/identity/users/:id/promotions', // an employee's promotions: a record with its own effective month, not a dated daily record
  '/api/identity/promotions', // every promotion, a record with its own effective month
  '/api/identity/employee-drafts', // half-filled onboarding forms, no financial-year dimension
  '/api/identity/employee-drafts/:id',
  '/api/territory/zones',
  '/api/territory/hqs',
  '/api/territory/places',
  '/api/planning/places',
  '/api/planning/destinations',
  '/api/territory/routes',
  '/api/territory/routes/:id',
  '/api/territory/routes/:id/assignments',
  '/api/territory/places/search',
  '/api/territory/my-routes',
  '/api/field-master-data/assignments/usage/:userId',
  '/api/territory/route-ticks/hq/:hqId',
  '/api/territory/route-ticks/user/:userId',
  '/api/territory/users/:userId/hq',
  '/api/territory/users/:userId/coverage',
  '/api/territory/users/:userId/routes',
  '/api/territory/users/:userId/team-hqs',
  '/api/territory/zones/:id/delete-impact',
  '/api/territory/hqs/:id/delete-impact',
  '/api/territory/routes/:id/delete-impact',
  '/api/territory/manager-candidates',
  '/api/territory/team-gaps',
  '/api/territory/team', // the manager's territory as it is now
  '/api/territory/team/hqs/:hqId/routes',
  '/api/territory/users/:userId/team-gaps',
  '/api/field-master-data/doctors/mine',
  '/api/field-master-data/doctors/assigned',
  '/api/field-master-data/doctors/team',
  '/api/field-master-data/chemists/added', // the chemists I added, whatever the year in view
  '/api/field-master-data/chemists/team', // who holds what now, not a dated record
  '/api/field-master-data/distributors/team',
  '/api/field-master-data/chemists/:id/assignments',
  '/api/field-master-data/chemists/:id/review', // one chemist a manager decides on: not a dated record
  '/api/field-master-data/doctors/added',
  '/api/field-master-data/doctors',
  '/api/field-master-data/doctors/:id',
  '/api/field-master-data/doctors/:id/assignments',
  '/api/field-master-data/doctors/:id/impact',
  '/api/field-master-data/doctors/:id/sample-allocations',
  '/api/field-master-data/products',
  '/api/field-master-data/specialties',
  '/api/field-master-data/specialties/:id',
  '/api/field-master-data/products/:id',
  '/api/field-master-data/distributors',
  '/api/field-master-data/distributors/:id',
  '/api/field-master-data/distributors/:id/impact',
  '/api/field-master-data/chemists',
  '/api/field-master-data/chemists/:id',
  '/api/hr/leave-types',
  '/api/hr/leave-policies',
  '/api/marketing/visuals',
  '/api/marketing/visuals/:id/delete-impact',
  // The visuals picked for a doctor: a standing list, not a record of any year.
  '/api/marketing/doctors/:doctorId/visuals',
  '/api/marketing/campaigns',
  // The upcoming-holidays list (PRD 6.2 D) — a calendar, not a report on a past year.
  '/api/hr/holidays',
  // The weekly off dates of a calendar range: the same calendar, computed from the setting.
  '/api/hr/weekly-offs',
  // Messages to a person: a feed of what is current, not a record of any year.
  '/api/inbox',
  '/api/inbox/unread-count',
  '/api/approvals/inbox/summary', // what waits on me right now: a live count, not a dated record
  '/api/team/members', // who is on my team today, not a dated record
  '/api/team/members/:id/summary', // one person of my team, today and the month asked for
  '/api/team/today', // takes its own day (today or earlier), read live from the daily records
  '/api/team/plans', // takes its own day, including tomorrow: a planning view, not a year's report
  '/api/team/day', // the board for one day, any day incl. tomorrow
  '/api/team/members/:id/days', // one person's month, which the phone's month stepper already bounds
  '/api/team/members/:id/days/:date', // one day of one person
  '/api/team/members/:id/attendance', // one person's month, bounded by the month stepper
  '/api/team/members/:id/doctors', // one person's doctors for a month
  '/api/team/doctors/:id', // one doctor held below the manager
  '/api/team/orders', // a short window the phone chooses (at most 93 days)
  '/api/team/stock', // takes its own month
  '/api/team/expenses', // takes its own month
  '/api/reports/doctor-sales', // takes its own month
  '/api/reports/doctor-sales-sheet', // takes its own month
  '/api/reports/doctor-sales-history/:id', // one doctor, the year holding its month
  '/api/reports/secondary-sheet', // takes its own year (and defaults to the current one)
  '/api/reports/employee-monthly-work', // takes its own month (the current one when left out)
  '/api/reports/tour-plan', // takes its own month
  '/api/team/leaves', // a short window the phone chooses (at most 93 days)
  '/api/inbox/messages',
  // Background sync: the phone never sends the year header on it (decision-log 2026-09-30).
  '/api/sync/pull',
  '/api/sync/drafts',
  // Month or record reports outside the toggle's agreed scope (sign-off J2): scoping them is a one-line change if that grows.
  '/api/marketing/targets/:userId',
  // An employee's targets for the months asked about (the year is the caller's choice inside the current one).
  '/api/marketing/targets',
  '/api/sales/monthly-stock',
  '/api/sales/monthly-stock/missing',
  '/api/field-activity/doctor-services',
  // The totals and the download take their own from/to dates (decision-log 2026-11-19).
  '/api/field-activity/doctor-services/summary',
  '/api/field-activity/doctor-services/report',
  '/api/field-activity/doctor-gifts',
  '/api/planning/late-grants',
  // The unified late-grant list, like the plan list it replaces, is filtered by the screen's own month and status.
  '/api/late-grants',
  '/api/late-grants/kinds',
  '/api/late-grants/preview',
  '/api/late-grants/eligible',
];

describe('financial-year route classification', () => {
  const routes = collect((createApp() as unknown as { _router: { stack: Layer[] } })._router.stack);

  it('finds the API’s GET routes', () => {
    expect(routes.length).toBeGreaterThan(40);
  });

  it('every GET route is classified — scoped, by-id or timeless', () => {
    const known = new Set([...SCOPED, ...BY_ID, ...TIMELESS]);
    const unclassified = routes.map((r) => r.path).filter((p) => !known.has(p));
    expect(unclassified, 'Classify these GET routes in financialYear.routes.test.ts (and add scopeToFinancialYear if they list dated records)').toEqual([]);
  });

  it('exactly the scoped routes carry the scope middleware', () => {
    const scoped = new Set(SCOPED);
    for (const r of routes) {
      if (scoped.has(r.path)) expect(r.rule, `${r.path} is listed as scoped but has no scopeToFinancialYear`).toBeDefined();
      else expect(r.rule, `${r.path} carries scopeToFinancialYear but is not listed as scoped`).toBeUndefined();
    }
    expect(routes.filter((r) => scoped.has(r.path)).length).toBe(SCOPED.length); // none listed that does not exist
  });

  it('no route is classified twice, and none listed that does not exist', () => {
    const all = [...SCOPED, ...BY_ID, ...TIMELESS];
    expect(new Set(all).size).toBe(all.length);
    const present = new Set(routes.map((r) => r.path));
    expect(all.filter((p) => !present.has(p))).toEqual([]);
  });
});
