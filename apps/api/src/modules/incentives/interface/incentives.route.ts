import { Router, type Request } from 'express';
import { z } from 'zod';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { authenticate } from '@/shared/http/authenticate.middleware.js';
import { requireRole } from '@/shared/http/authorize.middleware.js';
import { scopeToFinancialYear } from '@/shared/http/financialYear.middleware.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { validate } from '@/shared/http/validate.middleware.js';
import type { IncentivesUseCase } from '../application/incentives.usecase.js';

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose a month.');
const day = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Choose a date.');
const objectId = z.string().regex(/^[a-f\d]{24}$/i);
const idParams = z.object({ id: objectId });
const paise = z.number().int().min(0).max(10_000_000_00).default(0);
const cuts = { tdsPaise: paise, pfPaise: paise, otherCutPaise: paise, otherCutNote: z.string().trim().max(60).nullable().default(null), employerPfPaise: paise };
const period = { userId: objectId, fromMonth: month, toMonth: month };

const slabKey = z.object({ scope: z.enum(['GRADE', 'EMPLOYEE']), refId: objectId });
const slabBody = slabKey.extend({
  slabs: z.array(z.object({ fromPercent: z.number().min(1).max(1000), ratePercent: z.number().min(0).max(100) })).max(10),
  off: z.boolean().default(false),
});
const monthsQuery = z.object({ fromMonth: month, toMonth: month });
const listQuery = monthsQuery.extend({ userId: objectId.optional() });

export function buildIncentivesRouter(incentives: IncentivesUseCase): Router {
  const router = Router();
  router.use(authenticate());
  const office = requireRole('ADMIN', 'HR', 'ACCOUNTANT');
  const slabbers = requireRole('ADMIN', 'HR');
  const payers = requireRole('ADMIN', 'ACCOUNTANT');
  const actor = (req: Request) => ({ id: req.user!.sub });
  const id = (req: Request) => String(req.params.id);
  const inYear = scopeToFinancialYear({ kind: 'month', from: 'fromMonth', to: 'toMonth', fill: true });

  router.get('/mine', requireRole('FIELD'), asyncHandler(async (req, res) => sendSuccess(req, res, await incentives.mine(req.user!.sub), 'Your incentives.', 200)));

  router.get('/slabs', office, asyncHandler(async (req, res) => sendSuccess(req, res, await incentives.slabSets(), 'Incentive slabs.', 200)));
  router.put('/slabs', slabbers, validate({ body: slabBody }), asyncHandler(async (req, res) => {
    await incentives.saveSlabs(req.body);
    return sendSuccess(req, res, null, 'Slabs saved.', 200);
  }));
  router.delete('/slabs/:scope/:refId', slabbers, validate({ params: slabKey }), asyncHandler(async (req, res) => {
    await incentives.removeSlabs(req.params.scope as 'GRADE' | 'EMPLOYEE', String(req.params.refId));
    return sendSuccess(req, res, null, 'Slabs removed.', 200);
  }));

  router.get('/eligible', office, inYear, validate({ query: monthsQuery }), asyncHandler(async (req, res) => sendSuccess(req, res, await incentives.eligible(req.query as z.output<typeof monthsQuery>), 'Incentives due.', 200)));
  router.get('/records', office, inYear, validate({ query: listQuery }), asyncHandler(async (req, res) => sendSuccess(req, res, await incentives.list(req.query as z.output<typeof listQuery>), 'Incentive history.', 200)));
  router.post('/approve', office, validate({ body: z.object({ ...period, ...cuts, payVia: z.enum(['SALARY', 'SEPARATE']), salaryMonth: month.nullable().default(null) }) }), asyncHandler(async (req, res) => {
    await incentives.approve(actor(req), req.body);
    return sendSuccess(req, res, null, 'Incentive approved.', 201);
  }));
  router.post('/reject', office, validate({ body: z.object({ ...period, reason: z.string().trim().min(2, 'Say why.').max(200) }) }), asyncHandler(async (req, res) => {
    await incentives.reject(actor(req), req.body);
    return sendSuccess(req, res, null, 'Incentive rejected.', 201);
  }));
  router.patch('/records/:id/cuts', office, validate({ params: idParams, body: z.object(cuts) }), asyncHandler(async (req, res) => {
    await incentives.setCuts(id(req), req.body);
    return sendSuccess(req, res, null, 'Saved.', 200);
  }));
  router.post('/records/:id/pay', payers, validate({ params: idParams, body: z.object({ paidOn: day, payMode: z.string().trim().min(1, 'Say how it was paid.').max(40), reference: z.string().trim().max(80).nullable().default(null) }) }), asyncHandler(async (req, res) => {
    await incentives.pay(actor(req), id(req), req.body);
    return sendSuccess(req, res, null, 'Marked paid.', 200);
  }));
  router.post('/records/:id/cancel', office, validate({ params: idParams }), asyncHandler(async (req, res) => {
    await incentives.cancel(id(req));
    return sendSuccess(req, res, null, 'Cancelled.', 200);
  }));
  return router;
}
