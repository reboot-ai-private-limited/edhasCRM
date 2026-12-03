import { Router } from 'express';
import { z, type ZodTypeAny } from 'zod';
import { AppError } from '@/shared/errors/AppError.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { authenticate } from '@/shared/http/authenticate.middleware.js';
import { requireRole } from '@/shared/http/authorize.middleware.js';
import { requiredParam } from '@/shared/http/params.util.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';
const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'Must be a valid id.');
import type { RouteTicksUseCase } from '../application/usecases/routeTicks.usecase.js';

const TAG = 'Territory / Routes per employee';
const bearer = [{ bearerAuth: [] }];
const json = (schema: ZodTypeAny) => ({ content: { 'application/json': { schema } } });

export const hqTicksParamsSchema = z.object({ hqId: objectIdSchema });
export const userTicksParamsSchema = z.object({ userId: objectIdSchema });
export const setTicksBodySchema = z.object({ routeIds: z.array(objectIdSchema).max(500) });

openApiRegistry.registerPath({
  method: 'get',
  path: '/api/territory/route-ticks/hq/{hqId}',
  tags: [TAG],
  summary: 'Admin/HR: the HQ’s routes, the people based there and which routes each works (2026-11-29)',
  security: bearer,
  request: { params: hqTicksParamsSchema },
  responses: { 200: { description: 'Routes, people and ticks, with doctors no ticked route reaches' } },
});
openApiRegistry.registerPath({
  method: 'get',
  path: '/api/territory/route-ticks/user/{userId}',
  tags: [TAG],
  summary: 'Admin/HR: one employee’s routes to tick (their HQ’s) and their ticks; null with no HQ',
  security: bearer,
  request: { params: userTicksParamsSchema },
  responses: { 200: { description: 'Routes and ticks' } },
});
openApiRegistry.registerPath({
  method: 'put',
  path: '/api/territory/route-ticks/user/{userId}',
  tags: [TAG],
  summary: 'Admin: set exactly which routes an employee works (others end, kept as history)',
  security: bearer,
  request: { params: userTicksParamsSchema, body: json(setTicksBodySchema) },
  responses: { 200: { description: 'Saved' }, 400: { description: 'A route that does not touch their HQ' }, 409: { description: 'No HQ set' } },
});

export function buildRouteTicksRouter(ticks: RouteTicksUseCase): Router {
  const router = Router();
  router.use(authenticate());
  router.get('/hq/:hqId', requireRole('ADMIN', 'HR'), validate({ params: hqTicksParamsSchema }), asyncHandler(async (req, res) => {
    sendSuccess(req, res, await ticks.forHq(requiredParam(req.params, 'hqId')), 'Routes per employee.', 200);
  }));
  router.get('/user/:userId', requireRole('ADMIN', 'HR'), validate({ params: userTicksParamsSchema }), asyncHandler(async (req, res) => {
    sendSuccess(req, res, await ticks.forUser(requiredParam(req.params, 'userId')), 'Employee routes to tick.', 200);
  }));
  router.put('/user/:userId', requireRole('ADMIN'), validate({ params: userTicksParamsSchema, body: setTicksBodySchema }), asyncHandler(async (req, res) => {
    if (!req.user) throw AppError.unauthenticated();
    sendSuccess(req, res, await ticks.set(requiredParam(req.params, 'userId'), req.body.routeIds, req.user.sub), 'Routes saved.', 200);
  }));
  return router;
}
