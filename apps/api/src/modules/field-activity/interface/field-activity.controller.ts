import type { Request, RequestHandler } from 'express';
import type { z } from 'zod';
import { AppError } from '@/shared/errors/AppError.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { requiredParam } from '@/shared/http/params.util.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import type { ListExpensesUseCase, MarkExpensePaidUseCase } from '../application/usecases/accountantExpenses.usecase.js';
import type { GrantExpenseMonthUseCase, ListExpenseMonthGrantsUseCase, RevokeExpenseMonthGrantUseCase } from '../application/usecases/expenseMonthGrants.usecase.js';
import type { ExpenseMonthService } from '../application/usecases/expenseMonth.usecase.js';
import type { ExpenseOverviewUseCase, ExpenseReviewService } from '../application/usecases/expenseReview.usecase.js';
import type { FinalizeExpenseMonthsUseCase } from '../application/usecases/expenseFinalize.usecase.js';
import type { AdjustExpenseService } from '../application/usecases/expenseAdjust.usecase.js';
import type { ListExpensePayoutsUseCase, PayMonthExpensesUseCase } from '../application/usecases/expensePayouts.usecase.js';
import { buildDoctorServicesWorkbook } from '../application/doctorServicesXlsx.js';
import type { RequestGiftUseCase, ReviewGiftRequestUseCase, AllocateGiftUseCase, CreateAdminDoctorServiceUseCase, GetDoctorServiceUseCase, ListDoctorServicesUseCase, SummariseDoctorServicesUseCase, ListGiftsUseCase, MarkDoctorServiceDoneUseCase } from '../application/usecases/servicesAndGifts.usecase.js';
import type { DeleteDcrRecordUseCase } from '../application/usecases/deleteDcrRecord.usecase.js';
import type { OverrideGeofenceUseCase } from '../application/usecases/overrideGeofence.usecase.js';
import type { GetDcrDetailUseCase } from '../application/usecases/getDcrDetail.usecase.js';
import type { Actor, ListAllDcrsUseCase, ListMyDcrsUseCase, ListTeamDcrsUseCase } from '../application/usecases/readDcrs.usecase.js';
import type { ExpenseProof } from '../application/expenseProof.js';
import type { CancelSampleRequestUseCase, CreateSampleRequestUseCase, ListSampleRequestsUseCase, MarkSampleRequestDoneUseCase, SampleAccountUseCase } from '../application/usecases/sampleRequests.usecase.js';
import type { requestGiftBodySchema, acceptGiftBodySchema, rejectGiftBodySchema, createSampleRequestBodySchema, listSampleRequestsQuerySchema, sampleRequestDoneBodySchema, sampleAccountQuerySchema, serviceSummaryQuerySchema, grantExpenseMonthBodySchema, listExpenseGrantsQuerySchema, expenseHistoryQuerySchema, expenseMonthQuerySchema, expenseReviewQuerySchema, expenseOverviewQuerySchema, adjustExpenseRowBodySchema, addExpenseRowBodySchema, finalizeExpensesBodySchema, otherExpenseBodySchema, listExpensesQuerySchema, allocateGiftBodySchema, doctorServiceFieldsSchema, listDcrsQuerySchema, listGiftsQuerySchema, listServicesQuerySchema, listTeamDcrsQuerySchema, overrideBodySchema } from './field-activity.schemas.js';

function actorOf(req: Request): Actor {
  if (!req.user) throw AppError.unauthenticated();
  return { id: req.user.sub, role: req.user.role };
}

export type FieldActivityHandlers = Record<'listDcrs' | 'teamDcrs' | 'getDcr' | 'overrideGeofence' | 'deleteCall' | 'deleteFollowup' | 'createAdminService' | 'listServices' | 'serviceSummary' | 'serviceReport' | 'getService' | 'markServiceDone' | 'allocateGift' | 'listGifts' | 'requestGift' | 'acceptGift' | 'rejectGift' | 'createSampleRequest' | 'mySampleRequests' | 'cancelSampleRequest' | 'sampleRequestQueue' | 'markSampleRequestDone' | 'sampleAccount' | 'listExpenses' | 'markExpensePaid' | 'listExpensePayouts' | 'payExpenses' | 'expenseStatement' | 'expenseHistory' | 'expenseStatementById' | 'expenseReview' | 'expenseOverview' | 'finalizeExpenses' | 'adjustExpenseRow' | 'addExpenseRow' | 'addOtherExpense' | 'updateOtherExpense' | 'deleteOtherExpense' | 'addExpenseProof' | 'removeExpenseProof' | 'submitExpenseMonth' | 'grantExpenseMonth' | 'listExpenseGrants' | 'revokeExpenseGrant', RequestHandler>;

export function makeFieldActivityControllers(u: {
  listMine: ListMyDcrsUseCase;
  listAll: ListAllDcrsUseCase;
  listTeam: ListTeamDcrsUseCase;
  get: GetDcrDetailUseCase;
  override: OverrideGeofenceUseCase;
  deleteRecord: DeleteDcrRecordUseCase;
  adminService: CreateAdminDoctorServiceUseCase;
  listServices: ListDoctorServicesUseCase;
  summariseServices: SummariseDoctorServicesUseCase;
  getService: GetDoctorServiceUseCase;
  markServiceDone: MarkDoctorServiceDoneUseCase;
  allocateGift: AllocateGiftUseCase;
  listGifts: ListGiftsUseCase;
  requestGift: RequestGiftUseCase;
  reviewGift: ReviewGiftRequestUseCase;
  createSampleRequest: CreateSampleRequestUseCase;
  cancelSampleRequest: CancelSampleRequestUseCase;
  listSampleRequests: ListSampleRequestsUseCase;
  markSampleRequestDone: MarkSampleRequestDoneUseCase;
  sampleAccount: SampleAccountUseCase;
  listExpenses: ListExpensesUseCase;
  listPayouts: ListExpensePayoutsUseCase;
  payExpenses: PayMonthExpensesUseCase;
  markPaid: MarkExpensePaidUseCase;
  expenseMonths: ExpenseMonthService;
  expenseReview: ExpenseReviewService;
  expenseOverview: ExpenseOverviewUseCase;
  expenseAdjust: AdjustExpenseService;
  finalizeExpenses: FinalizeExpenseMonthsUseCase;
  grantExpense: GrantExpenseMonthUseCase;
  listExpenseGrants: ListExpenseMonthGrantsUseCase;
  revokeExpenseGrant: RevokeExpenseMonthGrantUseCase;
  expenseProof: ExpenseProof;
}): FieldActivityHandlers {
  return {
    // FIELD: their own. ADMIN: anyone's — `userId` is required, so "everyone's" is never an accident.
    listDcrs: asyncHandler(async (req, res) => {
      const { from, to, userId } = req.query as unknown as z.output<typeof listDcrsQuerySchema>;
      const actor = actorOf(req);
      if (actor.role === 'ADMIN') {
        if (!userId) throw AppError.badRequest('Say whose reports to list.', { field: 'userId' });
        return sendSuccess(req, res, await u.listAll.execute(from, to, userId), 'Daily reports.', 200);
      }
      sendSuccess(req, res, await u.listMine.execute(actor.id, from, to), 'Your daily reports.', 200);
    }),
    teamDcrs: asyncHandler(async (req, res) => {
      const { from, to, userId } = req.query as unknown as z.output<typeof listTeamDcrsQuerySchema>;
      sendSuccess(req, res, await u.listTeam.execute(actorOf(req), from, to, userId ?? null), 'Your team’s daily reports.', 200);
    }),
    overrideGeofence: asyncHandler(async (req, res) => {
      const { comment } = req.body as z.output<typeof overrideBodySchema>;
      const call = await u.override.execute(actorOf(req), requiredParam(req.params, 'id'), requiredParam(req.params, 'callId'), comment);
      sendSuccess(req, res, { id: call.id, geofence: call.geofence }, 'The call was accepted.', 200);
    }),
    deleteCall: asyncHandler(async (req, res) => {
      await u.deleteRecord.deleteCall(actorOf(req).id, requiredParam(req.params, 'id'), requiredParam(req.params, 'callId'));
      sendSuccess(req, res, null, 'The call was removed from today’s report.', 200);
    }),
    deleteFollowup: asyncHandler(async (req, res) => {
      await u.deleteRecord.deleteFollowup(actorOf(req).id, requiredParam(req.params, 'id'), requiredParam(req.params, 'callId'));
      sendSuccess(req, res, null, 'The follow-up was removed from today’s report.', 200);
    }),
    createAdminService: asyncHandler(async (req, res) =>
      sendSuccess(req, res, await u.adminService.execute(actorOf(req).id, req.body as z.output<typeof doctorServiceFieldsSchema>), 'The service was recorded.', 201),
    ),
    listServices: asyncHandler(async (req, res) => {
      const q = req.query as unknown as z.output<typeof listServicesQuerySchema>;
      const data = q.page ? await u.listServices.page(actorOf(req), q, { page: q.page, pageSize: q.pageSize }) : await u.listServices.execute(actorOf(req), q);
      sendSuccess(req, res, data, 'Doctor services.', 200);
    }),
    serviceSummary: asyncHandler(async (req, res) =>
      sendSuccess(req, res, (await u.summariseServices.execute(actorOf(req), req.query as unknown as z.output<typeof serviceSummaryQuerySchema>)).summary, 'Doctor service totals.', 200),
    ),
    serviceReport: asyncHandler(async (req, res) => {
      const q = req.query as unknown as z.output<typeof serviceSummaryQuerySchema>;
      const { summary, requests } = await u.summariseServices.execute(actorOf(req), q);
      const label = [q.scope === 'team' ? 'My team' : q.scope === 'mine' ? 'Mine' : 'All requests', q.userId && requests[0]?.userName ? requests[0].userName : null, q.from || q.to ? `${q.from ?? 'start'} to ${q.to ?? 'today'}` : null].filter(Boolean).join(' · ');
      const file = await buildDoctorServicesWorkbook({ label, summary, requests });
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="doctor-services${q.from ? `-${q.from}` : ''}${q.to ? `-to-${q.to}` : ''}.xlsx"`);
      res.status(200).send(file);
    }),
    markServiceDone: asyncHandler(async (req, res) => sendSuccess(req, res, await u.markServiceDone.execute(actorOf(req).id, requiredParam(req.params, 'id')), 'The service was marked done.', 200)),
    getService: asyncHandler(async (req, res) => sendSuccess(req, res, await u.getService.execute(actorOf(req), requiredParam(req.params, 'id')), 'Doctor service.', 200)),
    allocateGift: asyncHandler(async (req, res) => sendSuccess(req, res, await u.allocateGift.execute(actorOf(req).id, req.body as z.output<typeof allocateGiftBodySchema>), 'The gift was allocated.', 201)),
    listGifts: asyncHandler(async (req, res) => sendSuccess(req, res, await u.listGifts.execute(actorOf(req), req.query as unknown as z.output<typeof listGiftsQuerySchema>), 'Doctor gifts.', 200)),
    requestGift: asyncHandler(async (req, res) => sendSuccess(req, res, await u.requestGift.execute(actorOf(req).id, req.body as z.output<typeof requestGiftBodySchema>), 'The gift request was sent.', 201)),
    acceptGift: asyncHandler(async (req, res) => {
      await u.reviewGift.accept(actorOf(req), requiredParam(req.params, 'id'), (req.body as z.output<typeof acceptGiftBodySchema>).amountPaise);
      sendSuccess(req, res, null, 'The request was accepted. The employee can now give the gift.', 200);
    }),
    rejectGift: asyncHandler(async (req, res) => {
      await u.reviewGift.reject(actorOf(req), requiredParam(req.params, 'id'), (req.body as z.output<typeof rejectGiftBodySchema>).reason);
      sendSuccess(req, res, null, 'The request was rejected.', 200);
    }),
    createSampleRequest: asyncHandler(async (req, res) => sendSuccess(req, res, await u.createSampleRequest.execute(actorOf(req).id, req.body as z.output<typeof createSampleRequestBodySchema>), 'The request was sent.', 201)),
    mySampleRequests: asyncHandler(async (req, res) => sendSuccess(req, res, await u.listSampleRequests.mine(actorOf(req).id), 'My sample and LBL requests.', 200)),
    cancelSampleRequest: asyncHandler(async (req, res) => {
      await u.cancelSampleRequest.execute(actorOf(req).id, requiredParam(req.params, 'id'));
      sendSuccess(req, res, null, 'The request was cancelled.', 200);
    }),
    sampleRequestQueue: asyncHandler(async (req, res) => sendSuccess(req, res, await u.listSampleRequests.queue(actorOf(req), req.query as unknown as z.output<typeof listSampleRequestsQuerySchema>), 'Sample and LBL requests.', 200)),
    markSampleRequestDone: asyncHandler(async (req, res) => sendSuccess(req, res, await u.markSampleRequestDone.execute(actorOf(req), requiredParam(req.params, 'id'), (req.body as z.output<typeof sampleRequestDoneBodySchema>).credits), 'The request was marked done and the employee credited.', 200)),
    sampleAccount: asyncHandler(async (req, res) => {
      const actor = actorOf(req);
      const { userId } = req.query as unknown as z.output<typeof sampleAccountQuerySchema>;
      sendSuccess(req, res, await u.sampleAccount.execute(actor, userId ?? actor.id), 'Samples and LBL: requested, credited, given.', 200);
    }),
    listExpenses: asyncHandler(async (req, res) => sendSuccess(req, res, await u.listExpenses.execute(req.query as unknown as z.output<typeof listExpensesQuerySchema>), 'Expenses to audit.', 200)),
    expenseStatement: asyncHandler(async (req, res) => {
      const { month, userId } = req.query as unknown as z.output<typeof expenseMonthQuerySchema>;
      const actor = actorOf(req);
      sendSuccess(req, res, await u.expenseMonths.statement(actor, userId ?? actor.id, month), 'The expense statement.', 200);
    }),
    expenseReview: asyncHandler(async (req, res) => {
      const { month, userId } = req.query as unknown as z.output<typeof expenseReviewQuerySchema>;
      sendSuccess(req, res, await u.expenseReview.review(actorOf(req), userId, month), 'The month, day by day.', 200);
    }),
    expenseOverview: asyncHandler(async (req, res) => {
      const { month } = req.query as unknown as z.output<typeof expenseOverviewQuerySchema>;
      sendSuccess(req, res, await u.expenseOverview.execute(actorOf(req), month), 'Every employee’s expenses for the month.', 200);
    }),
    finalizeExpenses: asyncHandler(async (req, res) => sendSuccess(req, res, await u.finalizeExpenses.execute(actorOf(req), req.body as z.output<typeof finalizeExpensesBodySchema>), 'The months were finalized.', 200)),
    adjustExpenseRow: asyncHandler(async (req, res) => sendSuccess(req, res, await u.expenseAdjust.editRow(actorOf(req), requiredParam(req.params, 'id'), req.body as z.output<typeof adjustExpenseRowBodySchema>), 'The amount was changed.', 200)),
    addExpenseRow: asyncHandler(async (req, res) => sendSuccess(req, res, await u.expenseAdjust.addRow(actorOf(req), req.body as z.output<typeof addExpenseRowBodySchema>), 'The amount was added.', 201)),
    expenseStatementById: asyncHandler(async (req, res) => sendSuccess(req, res, await u.expenseMonths.statementByRecord(actorOf(req), requiredParam(req.params, 'id')), 'The expense statement.', 200)),
    expenseHistory: asyncHandler(async (req, res) => {
      const { userId } = req.query as unknown as z.output<typeof expenseHistoryQuerySchema>;
      const actor = actorOf(req);
      sendSuccess(req, res, await u.expenseMonths.history(actor, userId ?? actor.id), 'Previous months’ expenses.', 200);
    }),
    addOtherExpense: asyncHandler(async (req, res) => sendSuccess(req, res, await u.expenseMonths.addOther(actorOf(req).id, req.body as z.output<typeof otherExpenseBodySchema>), 'The expense was added.', 201)),
    updateOtherExpense: asyncHandler(async (req, res) => {
      await u.expenseMonths.updateOther(actorOf(req).id, requiredParam(req.params, 'id'), req.body as z.output<typeof otherExpenseBodySchema>);
      sendSuccess(req, res, null, 'The expense was changed.', 200);
    }),
    deleteOtherExpense: asyncHandler(async (req, res) => {
      await u.expenseMonths.deleteOther(actorOf(req).id, requiredParam(req.params, 'id'));
      sendSuccess(req, res, null, 'The expense was removed.', 200);
    }),
    addExpenseProof: asyncHandler(async (req, res) => {
      if (!req.file) throw AppError.badRequest('A file is required.', { field: 'file' });
      const files = await u.expenseProof.add(actorOf(req).id, requiredParam(req.params, 'id'), { buffer: req.file.buffer, name: req.file.originalname });
      sendSuccess(req, res, files, 'Proof attached.', 201);
    }),
    removeExpenseProof: asyncHandler(async (req, res) =>
      sendSuccess(req, res, await u.expenseProof.remove(actorOf(req).id, requiredParam(req.params, 'id'), requiredParam(req.params, 'attachmentId')), 'Proof removed.', 200),
    ),
    grantExpenseMonth: asyncHandler(async (req, res) => sendSuccess(req, res, await u.grantExpense.execute(actorOf(req), req.body as z.output<typeof grantExpenseMonthBodySchema>), 'Late expenses allowed.', 201)),
    listExpenseGrants: asyncHandler(async (req, res) => sendSuccess(req, res, await u.listExpenseGrants.execute(actorOf(req), req.query as unknown as z.output<typeof listExpenseGrantsQuerySchema>), 'Late-expense exceptions.', 200)),
    revokeExpenseGrant: asyncHandler(async (req, res) => sendSuccess(req, res, await u.revokeExpenseGrant.execute(actorOf(req), requiredParam(req.params, 'id')), 'Late-expense exception revoked.', 200)),
    submitExpenseMonth: asyncHandler(async (req, res) => sendSuccess(req, res, await u.expenseMonths.submit(actorOf(req).id, requiredParam(req.params, 'month')), 'The month was sent for approval.', 200)),
    listExpensePayouts: asyncHandler(async (req, res) => sendSuccess(req, res, await u.listPayouts.execute((req.query as { month: string }).month), 'Expense payouts.', 200)),
    payExpenses: asyncHandler(async (req, res) => {
      const body = req.body as { month: string; userIds?: string[] };
      sendSuccess(req, res, await u.payExpenses.execute(actorOf(req).id, body), 'The expenses were marked paid.', 200);
    }),
    markExpensePaid: asyncHandler(async (req, res) => sendSuccess(req, res, await u.markPaid.execute(actorOf(req).id, requiredParam(req.params, 'id')), 'The expense was marked paid.', 200)),
    getDcr: asyncHandler(async (req, res) => sendSuccess(req, res, await u.get.execute(actorOf(req), requiredParam(req.params, 'id')), 'Daily report.', 200)),
  };
}
