import { z } from 'zod';
import { calendarDateSchema } from '@/shared/time/calendarSchemas.js';

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Must be a valid id.');

export const ordersQuerySchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM.'),
  type: z.enum(['DISTRIBUTOR', 'CHEMIST']).optional(),
  status: z.enum(['PLACED', 'DONE', 'CANCELLED']).optional(),
  mrId: objectId.optional(),
});
export const orderIdParamsSchema = z.object({ id: objectId });

const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM.');
export const salesYearQuerySchema = z.object({ year: z.coerce.number().int().min(2000).max(2100), distributorId: objectId.optional(), productId: objectId.optional() });
export const salesStatementQuerySchema = z.object({ month: monthSchema, distributorId: objectId.optional(), productId: objectId.optional() });
export const stockQuerySchema = z.object({ month: monthSchema });
export const taDaYearQuerySchema = z.object({ year: z.coerce.number().int().min(2000).max(2100) });
export const taDaDaysQuerySchema = z.object({ userId: objectId, month: monthSchema });
export const dcrYearQuerySchema = z.object({ year: z.coerce.number().int().min(2000).max(2100) });
export const dcrCoverageQuerySchema = z.object({ userId: objectId, month: monthSchema });
/** The employee's own reports (/reports/me): the person is always the signed-in user, so there is no userId to send. */
export const myMonthQuerySchema = z.object({ month: monthSchema });
export const doctorVisitsQuerySchema = z.object({ month: monthSchema, userId: objectId.optional() });
/** Call average & coverage (2026-11-27): whole months, optionally one zone, HQ or manager's team. */
export const callPerformanceQuerySchema = z.object({ fromMonth: monthSchema, toMonth: monthSchema, zoneId: objectId.optional(), hqId: objectId.optional(), managerId: objectId.optional() });
export const callPerformanceMissedQuerySchema = z.object({ fromMonth: monthSchema, toMonth: monthSchema });
export const userIdParamsSchema = z.object({ userId: objectId });
export const salaryYearQuerySchema = z.object({ year: z.coerce.number().int().min(2000).max(2100) });

export const salesDashboardQuerySchema = z
  .object({
    from: calendarDateSchema,
    to: calendarDateSchema,
    search: z.string().trim().min(1).optional(),
    page: z.coerce.number().int().positive().default(1),
    pageSize: z.coerce.number().int().positive().max(100).default(25),
  })
  .refine((q) => q.from <= q.to, { message: 'The range ends before it starts.', path: ['to'] });

export const teamOverviewQuerySchema = z.object({
  month: monthSchema,
  scope: z.enum(['direct', 'indirect', 'all']).default('all'),
  userId: objectId.optional(),
  search: z.string().trim().min(1).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(25),
});

export const employeeSalesQuerySchema = z
  .object({ userId: objectId, from: monthSchema, to: monthSchema })
  .refine((q) => q.from <= q.to, { message: 'The range ends before it starts.', path: ['to'] });

/** The window of the by-product, by-distributor and by-employee sales reports: a financial year, and a month or quarter of it (or all of it). */
const salesWindowShape = {
  year: z.coerce.number().int().min(2000).max(2100),
  period: z.enum(['month', 'quarter', 'year']).default('year'),
  month: monthSchema.optional(),
  quarter: z.coerce.number().int().min(1).max(4).optional(),
};
export const salesByProductQuerySchema = z.object({ ...salesWindowShape, distributorId: objectId.optional() });
export const salesByDistributorQuerySchema = z.object({ ...salesWindowShape, productId: objectId.optional() });
export const salesByEmployeeQuerySchema = z.object({ ...salesWindowShape, search: z.string().trim().min(1).optional() });

/** One employee's Secondary Sales sheet: the year a financial year starts in (the current one when left out). */
export const doctorSalesReportQuerySchema = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), userId: objectId.optional() });
export const secondarySheetQuerySchema = z.object({ userId: objectId, year: z.coerce.number().int().min(2000).max(2100).optional() });

/** One employee's month: the Daily Work report and the Expense report (the month that holds today when left out). */
export const tourPlanQuerySchema = z.object({ userId: objectId, month: monthSchema });
export const employeeMonthQuerySchema = z.object({ userId: objectId, month: monthSchema.optional() });
