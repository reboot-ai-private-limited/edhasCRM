/** Purchase invoices (decision-log 2026-12-08): what Edhas buys, from whom, batch by batch. All money is whole paise. */

export interface SupplierInput {
  name: string;
  address: string | null;
  gstin: string | null;
  stateName: string | null;
  stateCode: string | null;
  phone: string | null;
  email: string | null;
  bankName: string | null;
  bankAccount: string | null;
  bankIfsc: string | null;
  /** The terms printed at the foot of their invoices. */
  declaration: string | null;
}

export interface SupplierDto extends SupplierInput {
  id: string;
  status: 'active' | 'inactive';
}

/** The "Buyer (Bill to)" block, kept on each invoice as typed. */
export interface PurchaseBuyer {
  name: string;
  address: string;
  gstin: string;
  stateName: string;
}

export interface PurchaseLineInput {
  productId: string;
  hsn: string | null;
  batchNo: string;
  /** `YYYY-MM`. */
  mfgMonth: string | null;
  /** `YYYY-MM-DD`. */
  expiryDate: string;
  packages: number | null;
  mrpPaise: number | null;
  quantity: number;
  freeQty: number;
  ratePaise: number;
  gstPercent: number;
}

export interface PurchaseInput {
  supplierId: string;
  invoiceNumber: string;
  invoiceDate: string;
  eWayBillNo: string | null;
  deliveryNote: string | null;
  deliveryNoteDate: string | null;
  dispatchDocNo: string | null;
  dispatchedThrough: string | null;
  destination: string | null;
  buyer: PurchaseBuyer;
  placeOfSupply: string | null;
  lines: PurchaseLineInput[];
  /** Freight and other charges, added after tax. */
  freightPaise: number;
  /** `null`: round to the nearest rupee. */
  roundOffPaise: number | null;
}

export interface PurchaseTotals {
  lineAmountsPaise: number[];
  taxablePaise: number;
  /** One row per GST rate: tax is worked out on each rate's total, as a printed invoice does. */
  taxes: Array<{ gstPercent: number; taxablePaise: number; gstPaise: number }>;
  gstPaise: number;
  /** Different states: IGST; the same state: CGST + SGST. */
  interState: boolean;
  freightPaise: number;
  roundOffPaise: number;
  totalPaise: number;
}

export interface PurchaseDto extends Omit<PurchaseInput, 'lines' | 'roundOffPaise' | 'freightPaise'> {
  id: string;
  supplier: SupplierInput;
  lines: Array<PurchaseLineInput & { productName: string; amountPaise: number }>;
  totals: PurchaseTotals;
  attachment: { url: string; name: string } | null;
  createdByName: string;
  createdAt: string;
  updatedByName: string | null;
  updatedAt: string | null;
}

export interface PurchaseRowDto {
  id: string;
  invoiceNumber: string;
  invoiceDate: string;
  supplierId: string;
  supplierName: string;
  units: number;
  taxablePaise: number;
  gstPaise: number;
  totalPaise: number;
  hasAttachment: boolean;
}

export interface PurchaseDefaultsDto {
  gstPercent: number;
  buyer: PurchaseBuyer;
}

/** The state code a GSTIN starts with (`19` = West Bengal). */
export const gstStateCode = (gstin: string | null | undefined): string | null => (gstin && /^\d{2}/.test(gstin) ? gstin.slice(0, 2) : null);

/** The same sums for the form's preview and the saved invoice. */
export function computePurchaseTotals(input: {
  lines: ReadonlyArray<{ quantity: number; ratePaise: number; gstPercent: number }>;
  freightPaise: number;
  roundOffPaise: number | null;
  supplierStateCode: string | null;
  buyerGstin: string;
}): PurchaseTotals {
  const lineAmountsPaise = input.lines.map((l) => l.quantity * l.ratePaise);
  const byRate = new Map<number, number>();
  input.lines.forEach((l, i) => byRate.set(l.gstPercent, (byRate.get(l.gstPercent) ?? 0) + lineAmountsPaise[i]!));
  const taxes = [...byRate].sort(([a], [b]) => a - b).map(([gstPercent, taxablePaise]) => ({ gstPercent, taxablePaise, gstPaise: Math.round((taxablePaise * gstPercent) / 100) }));
  const taxablePaise = lineAmountsPaise.reduce((n, a) => n + a, 0);
  const gstPaise = taxes.reduce((n, t) => n + t.gstPaise, 0);
  const exact = taxablePaise + gstPaise + input.freightPaise;
  const roundOffPaise = input.roundOffPaise ?? Math.round(exact / 100) * 100 - exact;
  const buyerState = gstStateCode(input.buyerGstin);
  return {
    lineAmountsPaise,
    taxablePaise,
    taxes,
    gstPaise,
    interState: !input.supplierStateCode || !buyerState || input.supplierStateCode !== buyerState,
    freightPaise: input.freightPaise,
    roundOffPaise,
    totalPaise: exact + roundOffPaise,
  };
}

// ── Batches and profit (2026-12-08) ─────────────────────────────────────────

/** Batches match ignoring case, spaces, hyphens and other marks: `AC 734C` is `ac-734c`. */
export const batchKey = (batchNo: string): string => batchNo.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** A batch that has been bought, for the batch picker on a sales line. */
export interface PurchaseBatchDto {
  productId: string;
  batchNo: string;
  /** `YYYY-MM`, as a sales line keeps it. */
  expiry: string;
  bought: number;
  /** Bought less delivered on Done orders; for information only, since history may be incomplete. */
  left: number;
}

/** Why a sold line has no cost: no batch on it, or the batch is in no purchase invoice. */
export type CostStatus = 'MATCHED' | 'NO_BATCH' | 'NOT_PURCHASED';

export interface ProfitFigures {
  /** All sales without GST, after discounts. */
  salesPaise: number;
  /** The part of sales whose cost is known; profit is worked out on this only. */
  matchedSalesPaise: number;
  costPaise: number;
  profitPaise: number;
  pendingSalesPaise: number;
  /** Delivered units, free ones included. */
  units: number;
}

export interface ProfitRow extends ProfitFigures {
  id: string;
  name: string;
}

export interface FinanceReportDto {
  totals: ProfitFigures;
  months: ProfitRow[];
  products: ProfitRow[];
  distributors: ProfitRow[];
  invoices: Array<ProfitRow & { invoiceNumber: string | null; date: string; distributorName: string }>;
  /** Profit on each supplier's batches, and what was bought from them in the range (without GST). */
  suppliers: Array<ProfitRow & { boughtPaise: number }>;
  employees: ProfitRow[];
  pending: Array<{ orderId: string; invoiceNumber: string | null; date: string; distributorName: string; productName: string; batchNo: string | null; units: number; salesPaise: number; status: Exclude<CostStatus, 'MATCHED'> }>;
}

export interface InvoiceProfitDto {
  totals: ProfitFigures;
  lines: Array<{ productName: string; batchNo: string | null; units: number; salesPaise: number; costPaise: number | null; profitPaise: number | null; status: CostStatus }>;
}
