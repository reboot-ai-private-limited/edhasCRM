import type { CorrectBatchesDto, FinanceReportDto, InvoiceProfitDto, PurchaseBatchDto, PurchaseDefaultsDto, PurchaseDto, PurchaseInput, PurchaseRowDto, SupplierDto, SupplierInput } from '@edhas/contracts';
import { request } from '../client';

export type PurchasesQuery = { supplierId?: string; from?: string; to?: string };

export const purchasesApi = {
  suppliers: (token: string, signal?: AbortSignal) => request<SupplierDto[]>('/finance/suppliers', { token, signal }),
  addSupplier: (token: string, body: SupplierInput) => request<SupplierDto>('/finance/suppliers', { method: 'POST', token, body }),
  saveSupplier: (token: string, id: string, body: SupplierInput & { status: SupplierDto['status'] }) => request<SupplierDto>(`/finance/suppliers/${id}`, { method: 'PATCH', token, body }),
  defaults: (token: string, signal?: AbortSignal) => request<PurchaseDefaultsDto>('/finance/purchase-defaults', { token, signal }),
  list: (token: string, query: PurchasesQuery, signal?: AbortSignal) => request<PurchaseRowDto[]>('/finance/purchases', { token, query, signal }),
  get: (token: string, id: string, signal?: AbortSignal) => request<PurchaseDto>(`/finance/purchases/${id}`, { token, signal }),
  create: (token: string, body: PurchaseInput) => request<PurchaseDto>('/finance/purchases', { method: 'POST', token, body }),
  update: (token: string, id: string, body: PurchaseInput) => request<PurchaseDto>(`/finance/purchases/${id}`, { method: 'PUT', token, body }),
  remove: (token: string, id: string) => request<null>(`/finance/purchases/${id}`, { method: 'DELETE', token }),
  attach: (token: string, id: string, body: FormData) => request<PurchaseDto>(`/finance/purchases/${id}/attachment`, { method: 'POST', token, body }),
};

export const financeApi = {
  batches: (token: string, signal?: AbortSignal) => request<PurchaseBatchDto[]>('/finance/batches', { token, signal }),
  report: (token: string, query: { from?: string; to?: string }, signal?: AbortSignal) => request<FinanceReportDto>('/finance/report', { token, query, signal }),
  invoiceProfit: (token: string, orderId: string, signal?: AbortSignal) => request<InvoiceProfitDto>(`/finance/invoice-profit/${orderId}`, { token, signal }),
  correctBatches: (token: string, orderId: string, body: CorrectBatchesDto) => request<null>(`/sales/invoices/${orderId}/batches`, { method: 'PATCH', token, body }),
};
