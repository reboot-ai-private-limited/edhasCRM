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
