import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { AppError } from '@/shared/errors/AppError.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { authenticate } from '@/shared/http/authenticate.middleware.js';
import { requireRole } from '@/shared/http/authorize.middleware.js';
import { scopeToFinancialYear } from '@/shared/http/financialYear.middleware.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { validate } from '@/shared/http/validate.middleware.js';
import { COMPANY_EXPENSE_CATEGORIES } from '@edhas/contracts';
import type { CompanyExpensesUseCase } from '../application/companyExpenses.usecase.js';
import type { CompanyReportUseCase } from '../application/companyReport.usecase.js';
import type { ProfitUseCase } from '../application/profit.usecase.js';
import type { PurchasesUseCase } from '../application/purchases.usecase.js';
import type { SuppliersUseCase } from '../application/suppliers.usecase.js';
import { MAX_INVOICE_FILE_BYTES } from '../domain/invoiceFile.js';

const optional = (max: number) => z.string().trim().max(max).nullable().default(null).transform((v) => v || null);
const day = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Choose a date.');
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose a month.');
const paise = z.number().int().min(0).max(10_000_000_00);
const idParams = z.object({ id: z.string().regex(/^[a-f\d]{24}$/i) });

export const supplierBodySchema = z.object({
  name: z.string().trim().min(2, 'Enter the supplier’s name.').max(120),
  address: optional(400),
  gstin: optional(15).refine((v) => v === null || /^\d{2}[A-Z0-9]{13}$/i.test(v), 'A GSTIN is 15 characters and starts with the state code.').transform((v) => v?.toUpperCase() ?? null),
  stateName: optional(60),
  stateCode: optional(2),
  phone: optional(60),
  email: optional(120),
  bankName: optional(120),
  bankAccount: optional(40),
  bankIfsc: optional(60),
  declaration: optional(1000),
});
const supplierUpdateSchema = supplierBodySchema.extend({ status: z.enum(['active', 'inactive']) });

const lineSchema = z.object({
  productId: z.string().regex(/^[a-f\d]{24}$/i, 'Choose the product.'),
  hsn: optional(8),
  batchNo: z.string().trim().min(1, 'Enter the batch number.').max(30),
  mfgMonth: month.nullable().default(null),
  expiryDate: day,
  packages: z.number().int().min(0).nullable().default(null),
  mrpPaise: paise.nullable().default(null),
  quantity: z.number().int().min(1, 'Enter the quantity.').max(10_000_000),
  freeQty: z.number().int().min(0).max(10_000_000).default(0),
  ratePaise: paise,
  gstPercent: z.number().min(0).max(28),
});

export const purchaseBodySchema = z.object({
  supplierId: z.string().regex(/^[a-f\d]{24}$/i, 'Choose the supplier.'),
  invoiceNumber: z.string().trim().min(1, 'Enter the invoice number.').max(40),
  invoiceDate: day,
  eWayBillNo: optional(40),
  deliveryNote: optional(60),
  deliveryNoteDate: day.nullable().default(null),
  dispatchDocNo: optional(60),
  dispatchedThrough: optional(60),
  destination: optional(60),
  buyer: z.object({ name: z.string().trim().min(1).max(120), address: z.string().trim().max(400), gstin: z.string().trim().max(15), stateName: z.string().trim().max(60) }),
  placeOfSupply: optional(60),
  lines: z.array(lineSchema).min(1, 'Add at least one product.').max(200),
  freightPaise: paise.default(0),
  roundOffPaise: z.number().int().min(-10_000).max(10_000).nullable().default(null),
});

export const companyExpenseBodySchema = z.object({
  date: day,
  category: z.enum(COMPANY_EXPENSE_CATEGORIES),
  amountPaise: paise.min(1, 'Enter the amount.'),
  paidTo: optional(120),
  note: optional(400),
});
const monthsQuery = z.object({ fromMonth: month, toMonth: month });

const listQuery = z.object({ supplierId: z.string().regex(/^[a-f\d]{24}$/i).optional(), from: day.optional(), to: day.optional() });

const uploadOne = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_INVOICE_FILE_BYTES, files: 1 } }).single('file');
function fileUpload(req: Request, res: Response, next: NextFunction): void {
  uploadOne(req, res, (err: unknown) => {
    if (!err) return next();
    next(AppError.badRequest((err as { code?: string }).code === 'LIMIT_FILE_SIZE' ? 'That file is over 5 MB.' : 'Invalid file upload.', { field: 'file' }));
  });
}

export function buildFinanceRouter(suppliers: SuppliersUseCase, purchases: PurchasesUseCase, profit: ProfitUseCase, expenses: CompanyExpensesUseCase, company: CompanyReportUseCase): Router {
  const router = Router();
  router.use(authenticate());
  const office = requireRole('ADMIN', 'ACCOUNTANT');
  const actor = (req: Request) => ({ id: req.user!.sub });
  const id = (req: Request) => String(req.params.id);

  router.get('/suppliers', office, asyncHandler(async (req, res) => sendSuccess(req, res, await suppliers.list(), 'Suppliers.', 200)));
  router.post('/suppliers', office, validate({ body: supplierBodySchema }), asyncHandler(async (req, res) => sendSuccess(req, res, await suppliers.create(req.body), 'Supplier added.', 201)));
  router.patch('/suppliers/:id', office, validate({ params: idParams, body: supplierUpdateSchema }), asyncHandler(async (req, res) => sendSuccess(req, res, await suppliers.update(id(req), req.body), 'Supplier saved.', 200)));

  router.get('/purchase-defaults', office, asyncHandler(async (req, res) => sendSuccess(req, res, await purchases.defaults(), 'Defaults for a new purchase.', 200)));
  router.get('/purchases', office, scopeToFinancialYear({ kind: 'date', from: 'from', to: 'to', fill: false }), validate({ query: listQuery }), asyncHandler(async (req, res) => sendSuccess(req, res, await purchases.list(req.query as z.output<typeof listQuery>), 'Purchase invoices.', 200)));
  router.post('/purchases', office, validate({ body: purchaseBodySchema }), asyncHandler(async (req, res) => sendSuccess(req, res, await purchases.create(actor(req), req.body), 'Purchase invoice saved.', 201)));
  router.get('/purchases/:id', office, validate({ params: idParams }), asyncHandler(async (req, res) => sendSuccess(req, res, await purchases.get(id(req)), 'Purchase invoice.', 200)));
  router.put('/purchases/:id', office, validate({ params: idParams, body: purchaseBodySchema }), asyncHandler(async (req, res) => sendSuccess(req, res, await purchases.update(actor(req), id(req), req.body), 'Purchase invoice saved.', 200)));
  router.delete('/purchases/:id', office, validate({ params: idParams }), asyncHandler(async (req, res) => {
    await purchases.remove(actor(req), id(req));
    return sendSuccess(req, res, null, 'Purchase invoice deleted.', 200);
  }));
  router.post('/purchases/:id/attachment', office, fileUpload, validate({ params: idParams }), asyncHandler(async (req, res) => {
    if (!req.file) throw AppError.badRequest('A file is required.', { field: 'file' });
    return sendSuccess(req, res, await purchases.attach(id(req), { buffer: req.file.buffer, name: req.file.originalname }), 'The file was attached.', 201);
  }));
  router.get('/batches', office, asyncHandler(async (req, res) => sendSuccess(req, res, await profit.batches(), 'Batches bought.', 200)));
  router.get('/expenses', office, scopeToFinancialYear({ kind: 'date', from: 'from', to: 'to', fill: false }), validate({ query: listQuery }), asyncHandler(async (req, res) => sendSuccess(req, res, await expenses.list(req.query as z.output<typeof listQuery>), 'Other expenses.', 200)));
  router.post('/expenses', office, validate({ body: companyExpenseBodySchema }), asyncHandler(async (req, res) => sendSuccess(req, res, await expenses.create(actor(req), req.body), 'Expense saved.', 201)));
  router.put('/expenses/:id', office, validate({ params: idParams, body: companyExpenseBodySchema }), asyncHandler(async (req, res) => sendSuccess(req, res, await expenses.update(actor(req), id(req), req.body), 'Expense saved.', 200)));
  router.delete('/expenses/:id', office, validate({ params: idParams }), asyncHandler(async (req, res) => {
    await expenses.remove(actor(req), id(req));
    return sendSuccess(req, res, null, 'Expense deleted.', 200);
  }));
  router.post('/expenses/:id/attachment', office, fileUpload, validate({ params: idParams }), asyncHandler(async (req, res) => {
    if (!req.file) throw AppError.badRequest('A file is required.', { field: 'file' });
    return sendSuccess(req, res, await expenses.attach(id(req), { buffer: req.file.buffer, name: req.file.originalname }), 'The file was attached.', 201);
  }));
  // Profit is Admin's alone.
  const admin = requireRole('ADMIN');
  router.get('/company', admin, scopeToFinancialYear({ kind: 'month', from: 'fromMonth', to: 'toMonth', fill: true }), validate({ query: monthsQuery }), asyncHandler(async (req, res) => sendSuccess(req, res, await company.report(req.query as z.output<typeof monthsQuery>), 'Company profit and loss.', 200)));
  router.get('/report', admin, scopeToFinancialYear({ kind: 'date', from: 'from', to: 'to', fill: true }), validate({ query: listQuery }), asyncHandler(async (req, res) => sendSuccess(req, res, await profit.report(req.query as z.output<typeof listQuery>), 'Profit and loss on product sales.', 200)));
  router.get('/invoice-profit/:id', admin, validate({ params: idParams }), asyncHandler(async (req, res) => sendSuccess(req, res, await profit.invoice(id(req)), 'Profit on this invoice.', 200)));
  return router;
}
