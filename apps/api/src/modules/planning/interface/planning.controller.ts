import type { WorkWithOptionsUseCase } from '../application/usecases/workWithOptions.usecase.js';
import type { Request, RequestHandler } from 'express';
import type { z } from 'zod';
import { AppError } from '@/shared/errors/AppError.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { requiredParam } from '@/shared/http/params.util.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import type { Actor } from '../application/planAccess.js';
import type { DeleteMonthlyPlanUseCase } from '../application/usecases/deleteMonthlyPlan.usecase.js';
import type { AmendMonthlyPlanUseCase } from '../application/usecases/amendMonthlyPlan.usecase.js';
import type { AmendDailyPlanUseCase } from '../application/usecases/amendDailyPlan.usecase.js';
import type { SetDailyPlanUseCase } from '../application/usecases/setDailyPlan.usecase.js';
import type { ListTeamRoutesUseCase, RouteOptionsUseCase } from '../application/usecases/teamRoutes.usecase.js';
import type { SuggestFromTeamUseCase } from '../application/usecases/suggestFromTeam.usecase.js';
import type { SetDailyPlanDoctorsUseCase } from '../application/usecases/setDailyPlanDoctors.usecase.js';
import type { GetDailyPlanUseCase } from '../application/usecases/getDailyPlan.usecase.js';
import type { ListPlanOwnerRoutesUseCase } from '../application/usecases/listPlanOwnerRoutes.usecase.js';
import type { GetMonthlyPlanUseCase } from '../application/usecases/getMonthlyPlan.usecase.js';
import type { GrantLateSubmitUseCase } from '../application/usecases/grantLateSubmit.usecase.js';
import type { ListDailyPlansUseCase } from '../application/usecases/listDailyPlans.usecase.js';
import type { ListLateSubmitGrantsUseCase } from '../application/usecases/listLateSubmitGrants.usecase.js';
import type { ListMonthlyPlansUseCase } from '../application/usecases/listMonthlyPlans.usecase.js';
import type { RevokeLateSubmitUseCase } from '../application/usecases/revokeLateSubmit.usecase.js';
import type { SaveMonthlyPlanUseCase } from '../application/usecases/saveMonthlyPlan.usecase.js';
import type { SubmitDailyPlanUseCase } from '../application/usecases/submitDailyPlan.usecase.js';
import type { SubmitMonthlyPlanUseCase } from '../application/usecases/submitMonthlyPlan.usecase.js';
import type {
  amendDailyPlanBodySchema,
  amendMonthlyPlanBodySchema,
  setDailyPlanDoctorsBodySchema,
  setDailyPlanBodySchema,
  teamSuggestQuerySchema,
  teamRoutesQuerySchema,
  routeOptionsQuerySchema, workWithOptionsQuerySchema,
  grantLateSubmitBodySchema,
  listDailyPlansQuerySchema,
  listLateSubmitGrantsQuerySchema,
  listMonthlyPlansQuerySchema,
  saveMonthlyPlanBodySchema,
  planDestinationsQuerySchema,
  planPlacesQuerySchema,
} from './planning.schemas.js';
import type { PlanPlacesUseCase } from '../application/usecases/planPlaces.usecase.js';

function actorOf(req: Request): Actor {
  if (!req.user) throw AppError.unauthenticated();
  return { id: req.user.sub, role: req.user.role };
}

type ListDailyQuery = z.output<typeof listDailyPlansQuerySchema>;
type SaveMonthlyBody = z.output<typeof saveMonthlyPlanBodySchema>;
type ListMonthlyQuery = z.output<typeof listMonthlyPlansQuerySchema>;
type GrantBody = z.output<typeof grantLateSubmitBodySchema>;
type ListGrantsQuery = z.output<typeof listLateSubmitGrantsQuerySchema>;

export type PlanningHandlers = Record<
  | 'setDoctors'
  | 'setDay'
  | 'teamSuggest'
  | 'teamRoutes'
  | 'places'
  | 'destinations'
  | 'routeOptions'
  | 'workWithOptions'
  | 'listDaily'
  | 'getDaily'
  | 'submitDaily'
  | 'saveMonthly'
  | 'listMonthly'
  | 'getMonthly'
  | 'getUserMonthly'
  | 'planOwnerRoutes'
  | 'submitMonthly'
  | 'grantLate'
  | 'listLateGrants'
  | 'revokeLate'
  | 'amendDaily'
  | 'amendMonthly'
  | 'deleteMonthly',
  RequestHandler
>;

export function makePlanningControllers(useCases: {
  amendDaily: AmendDailyPlanUseCase;
  amendMonthly: AmendMonthlyPlanUseCase;
  deleteMonthly: DeleteMonthlyPlanUseCase;
  setDoctors: SetDailyPlanDoctorsUseCase;
  setDay: SetDailyPlanUseCase;
  teamSuggest: SuggestFromTeamUseCase;
  teamRoutes: ListTeamRoutesUseCase;
  routeOptions: RouteOptionsUseCase;
  workWithOptions: WorkWithOptionsUseCase;
  planPlaces: PlanPlacesUseCase;
  listDaily: ListDailyPlansUseCase;
  getDaily: GetDailyPlanUseCase;
  submitDaily: SubmitDailyPlanUseCase;
  saveMonthly: SaveMonthlyPlanUseCase;
  listMonthly: ListMonthlyPlansUseCase;
  getMonthly: GetMonthlyPlanUseCase;
  planOwnerRoutes: ListPlanOwnerRoutesUseCase;
  submitMonthly: SubmitMonthlyPlanUseCase;
  grantLate: GrantLateSubmitUseCase;
  listLateGrants: ListLateSubmitGrantsUseCase;
  revokeLate: RevokeLateSubmitUseCase;
}): PlanningHandlers {
  return {
    setDoctors: asyncHandler(async (req, res) => {
      const { planDate, doctorIds } = req.body as z.output<typeof setDailyPlanDoctorsBodySchema>;
      sendSuccess(req, res, await useCases.setDoctors.execute(actorOf(req).id, planDate, doctorIds), 'Doctors saved.', 200);
    }),
    setDay: asyncHandler(async (req, res) => {
      const { planDate, ...input } = req.body as z.output<typeof setDailyPlanBodySchema>;
      sendSuccess(req, res, await useCases.setDay.execute(actorOf(req).id, planDate, input), 'Plan saved.', 200);
    }),
    places: asyncHandler(async (req, res) => {
      const { userId } = req.query as z.output<typeof planPlacesQuerySchema>;
      sendSuccess(req, res, await useCases.planPlaces.places(actorOf(req), userId), 'The places this plan can go to.', 200);
    }),
    destinations: asyncHandler(async (req, res) => {
      const { userId, fromPlaceId } = req.query as z.output<typeof planDestinationsQuerySchema>;
      sendSuccess(req, res, await useCases.planPlaces.destinations(actorOf(req), fromPlaceId, userId), 'Where a day from this place can go.', 200);
    }),
    teamRoutes: asyncHandler(async (req, res) => {
      const query = req.query as unknown as z.output<typeof teamRoutesQuerySchema>;
      sendSuccess(req, res, await useCases.teamRoutes.execute(actorOf(req).id, query), 'The routes held by your team.', 200);
    }),
    routeOptions: asyncHandler(async (req, res) => {
      const { routeIds } = req.query as unknown as z.output<typeof routeOptionsQuerySchema>;
      sendSuccess(req, res, await useCases.routeOptions.execute(actorOf(req).id, routeIds), 'The people and doctors on these routes.', 200);
    }),
    teamSuggest: asyncHandler(async (req, res) => {
      const { date, userIds } = req.query as unknown as z.output<typeof teamSuggestQuerySchema>;
      sendSuccess(req, res, await useCases.teamSuggest.execute(actorOf(req).id, date, userIds), 'Routes and doctors of the people you would work with.', 200);
    }),
    workWithOptions: asyncHandler(async (req, res) => {
      const { date } = req.query as unknown as z.output<typeof workWithOptionsQuerySchema>;
      sendSuccess(req, res, await useCases.workWithOptions.execute(actorOf(req).id, date), 'Who you can work with that day.', 200);
    }),
    listDaily: asyncHandler(async (req, res) => {
      const { from, to } = req.query as unknown as ListDailyQuery;
      sendSuccess(req, res, await useCases.listDaily.execute(actorOf(req).id, from, to), 'Your daily plans.', 200);
    }),
    getDaily: asyncHandler(async (req, res) => {
      const plan = await useCases.getDaily.execute(actorOf(req), requiredParam(req.params, 'id'));
      sendSuccess(req, res, plan, 'Daily plan.', 200);
    }),
    submitDaily: asyncHandler(async (req, res) => {
      const request = await useCases.submitDaily.execute(actorOf(req).id, requiredParam(req.params, 'id'));
      sendSuccess(req, res, request, 'Plan submitted for approval.', 200);
    }),
    saveMonthly: asyncHandler(async (req, res) => {
      const { planMonth, entries } = req.body as SaveMonthlyBody;
      const plan = await useCases.saveMonthly.execute(actorOf(req).id, planMonth, entries);
      sendSuccess(req, res, plan, 'Plan saved.', 200);
    }),
    listMonthly: asyncHandler(async (req, res) => {
      const { from, to } = req.query as unknown as ListMonthlyQuery;
      sendSuccess(req, res, await useCases.listMonthly.execute(actorOf(req).id, from, to), 'Your monthly plans.', 200);
    }),
    getMonthly: asyncHandler(async (req, res) => {
      const plan = await useCases.getMonthly.execute(actorOf(req), requiredParam(req.params, 'id'));
      sendSuccess(req, res, plan, 'Monthly plan.', 200);
    }),
    getUserMonthly: asyncHandler(async (req, res) => {
      const plan = await useCases.getMonthly.forUserMonth(actorOf(req), requiredParam(req.params, 'userId'), requiredParam(req.params, 'month'));
      sendSuccess(req, res, plan, 'Monthly plan.', 200);
    }),
    planOwnerRoutes: asyncHandler(async (req, res) => {
      const routes = await useCases.planOwnerRoutes.execute(actorOf(req), requiredParam(req.params, 'id'));
      sendSuccess(req, res, routes, 'Routes the plan’s owner covers.', 200);
    }),
    submitMonthly: asyncHandler(async (req, res) => {
      const request = await useCases.submitMonthly.execute(actorOf(req).id, requiredParam(req.params, 'id'));
      sendSuccess(req, res, request, 'Plan submitted for approval.', 200);
    }),
    grantLate: asyncHandler(async (req, res) => {
      const grant = await useCases.grantLate.execute(actorOf(req), req.body as GrantBody);
      sendSuccess(req, res, grant, 'Late submission allowed.', 201);
    }),
    listLateGrants: asyncHandler(async (req, res) => {
      const { page, pageSize, ...filter } = req.query as unknown as ListGrantsQuery;
      const result = await useCases.listLateGrants.execute(actorOf(req), filter, { page, pageSize });
      sendSuccess(req, res, result, 'Late-submission exceptions.', 200);
    }),
    amendDaily: asyncHandler(async (req, res) => {
      const { reason, ...day } = req.body as z.output<typeof amendDailyPlanBodySchema>;
      const plan = await useCases.amendDaily.execute(actorOf(req), requiredParam(req.params, 'id'), day, reason);
      sendSuccess(req, res, plan, 'Plan amended.', 200);
    }),
    amendMonthly: asyncHandler(async (req, res) => {
      const { entries, reason } = req.body as z.output<typeof amendMonthlyPlanBodySchema>;
      const plan = await useCases.amendMonthly.execute(actorOf(req), requiredParam(req.params, 'id'), entries, reason);
      sendSuccess(req, res, plan, 'Plan amended.', 200);
    }),
    deleteMonthly: asyncHandler(async (req, res) => {
      await useCases.deleteMonthly.execute(actorOf(req), requiredParam(req.params, 'id'));
      sendSuccess(req, res, null, 'Plan deleted.', 200);
    }),
    revokeLate: asyncHandler(async (req, res) => {
      const grant = await useCases.revokeLate.execute(actorOf(req), requiredParam(req.params, 'id'));
      sendSuccess(req, res, grant, 'Late-submission exception revoked.', 200);
    }),
  };
}
