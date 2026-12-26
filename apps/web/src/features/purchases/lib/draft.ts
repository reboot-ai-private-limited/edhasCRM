import { computePurchaseTotals, gstStateCode, type PurchaseDefaultsDto, type PurchaseDto, type PurchaseInput, type SupplierDto } from '@edhas/contracts';
import { paiseToRupees, rupeesToPaise } from '@/lib/money';

/** The form as typed: every box is text until it is saved. */
export interface LineDraft {
  key: number;
  productId: string;
  hsn: string;
  batchNo: string;
  mfgMonth: string;
  expiryDate: string;
  packages: string;
  mrp: string;
  quantity: string;
  freeQty: string;
  rate: string;
  gst: string;
}

export interface PurchaseDraft {
  supplierId: string;
  invoiceNumber: string;
  invoiceDate: string;
  eWayBillNo: string;
  deliveryNote: string;
  deliveryNoteDate: string;
  dispatchDocNo: string;
  dispatchedThrough: string;
  destination: string;
  buyerName: string;
  buyerAddress: string;
  buyerGstin: string;
  buyerState: string;
  placeOfSupply: string;
  lines: LineDraft[];
  freight: string;
  /** Empty: rounded to the nearest rupee. */
  roundOff: string;
}

let nextKey = 0;
export const emptyLine = (gstPercent: number): LineDraft => ({ key: (nextKey += 1), productId: '', hsn: '', batchNo: '', mfgMonth: '', expiryDate: '', packages: '', mrp: '', quantity: '', freeQty: '', rate: '', gst: String(gstPercent) });

export const newDraft = (defaults: PurchaseDefaultsDto, today: string): PurchaseDraft => ({
  supplierId: '',
  invoiceNumber: '',
  invoiceDate: today,
  eWayBillNo: '',
  deliveryNote: '',
  deliveryNoteDate: '',
  dispatchDocNo: '',
  dispatchedThrough: '',
  destination: '',
  buyerName: defaults.buyer.name,
  buyerAddress: defaults.buyer.address,
  buyerGstin: defaults.buyer.gstin,
  buyerState: defaults.buyer.stateName,
  placeOfSupply: defaults.buyer.stateName,
  lines: [emptyLine(defaults.gstPercent)],
  freight: '',
  roundOff: '',
});

export const draftOf = (p: PurchaseDto): PurchaseDraft => ({
  supplierId: p.supplierId,
  invoiceNumber: p.invoiceNumber,
  invoiceDate: p.invoiceDate,
  eWayBillNo: p.eWayBillNo ?? '',
  deliveryNote: p.deliveryNote ?? '',
  deliveryNoteDate: p.deliveryNoteDate ?? '',
  dispatchDocNo: p.dispatchDocNo ?? '',
  dispatchedThrough: p.dispatchedThrough ?? '',
  destination: p.destination ?? '',
  buyerName: p.buyer.name,
  buyerAddress: p.buyer.address,
  buyerGstin: p.buyer.gstin,
  buyerState: p.buyer.stateName,
  placeOfSupply: p.placeOfSupply ?? '',
  lines: p.lines.map((l) => ({
    key: (nextKey += 1),
    productId: l.productId,
    hsn: l.hsn ?? '',
    batchNo: l.batchNo,
    mfgMonth: l.mfgMonth ?? '',
    expiryDate: l.expiryDate,
    packages: l.packages === null ? '' : String(l.packages),
    mrp: l.mrpPaise === null ? '' : paiseToRupees(l.mrpPaise),
    quantity: String(l.quantity),
    freeQty: l.freeQty ? String(l.freeQty) : '',
    rate: paiseToRupees(l.ratePaise),
    gst: String(l.gstPercent),
  })),
  freight: p.totals.freightPaise ? paiseToRupees(p.totals.freightPaise) : '',
  // Keep a round-off the office typed; the automatic one is worked out again.
  roundOff: p.totals.roundOffPaise === computePurchaseTotals({ lines: p.lines, freightPaise: p.totals.freightPaise, roundOffPaise: null, supplierStateCode: null, buyerGstin: '' }).roundOffPaise ? '' : (p.totals.roundOffPaise / 100).toFixed(2),
});

const whole = (v: string): number | null => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : null);
const signedPaise = (v: string): number | null => {
  const paise = rupeesToPaise(v.trim().replace(/^-/, ''));
  return paise === null ? null : v.trim().startsWith('-') ? -paise : paise;
};

export function totalsOf(draft: PurchaseDraft, supplier: SupplierDto | undefined) {
  return computePurchaseTotals({
    lines: draft.lines.map((l) => ({ quantity: whole(l.quantity) ?? 0, ratePaise: rupeesToPaise(l.rate) ?? 0, gstPercent: Number(l.gst) || 0 })),
    freightPaise: rupeesToPaise(draft.freight) ?? 0,
    roundOffPaise: draft.roundOff.trim() ? signedPaise(draft.roundOff) : null,
    supplierStateCode: supplier ? (supplier.stateCode ?? gstStateCode(supplier.gstin)) : null,
    buyerGstin: draft.buyerGstin,
  });
}

/** Everything wrong, keyed by field (`lines.0.quantity`); or the body to send. */
export function toInput(d: PurchaseDraft): { errors: Record<string, string> } | { body: PurchaseInput } {
  const errors: Record<string, string> = {};
  if (!d.supplierId) errors.supplierId = 'Choose the supplier.';
  if (!d.invoiceNumber.trim()) errors.invoiceNumber = 'Enter the invoice number.';
  if (!d.invoiceDate) errors.invoiceDate = 'Choose the invoice date.';
  if (!d.buyerName.trim()) errors.buyerName = 'Enter the buyer’s name.';
  const lines: PurchaseInput['lines'] = [];
  for (const [i, l] of d.lines.entries()) {
    const wrong = (field: string, message: string) => (errors[`lines.${i}.${field}`] = message);
    const quantity = whole(l.quantity);
    const ratePaise = rupeesToPaise(l.rate);
    const gst = Number(l.gst);
    if (!l.productId) wrong('productId', 'Choose the product.');
    if (!l.batchNo.trim()) wrong('batchNo', 'Enter the batch.');
    if (!l.expiryDate) wrong('expiryDate', 'Choose the date.');
    if (!quantity) wrong('quantity', 'Enter it.');
    if (ratePaise === null) wrong('rate', 'Enter the rate.');
    if (l.gst.trim() === '' || !(gst >= 0 && gst <= 28)) wrong('gst', '0 to 28.');
    if (l.mrp.trim() && rupeesToPaise(l.mrp) === null) wrong('mrp', 'Not an amount.');
    lines.push({
      productId: l.productId,
      hsn: l.hsn.trim() || null,
      batchNo: l.batchNo.trim(),
      mfgMonth: l.mfgMonth || null,
      expiryDate: l.expiryDate,
      packages: whole(l.packages),
      mrpPaise: l.mrp.trim() ? rupeesToPaise(l.mrp) : null,
      quantity: quantity ?? 0,
      freeQty: whole(l.freeQty) ?? 0,
      ratePaise: ratePaise ?? 0,
      gstPercent: gst,
    });
  }
  if (d.freight.trim() && rupeesToPaise(d.freight) === null) errors.freight = 'Not an amount.';
  if (d.roundOff.trim() && signedPaise(d.roundOff) === null) errors.roundOff = 'Not an amount.';
  if (Object.keys(errors).length > 0) return { errors };
  const text = (v: string) => v.trim() || null;
  return {
    body: {
      supplierId: d.supplierId,
      invoiceNumber: d.invoiceNumber.trim(),
      invoiceDate: d.invoiceDate,
      eWayBillNo: text(d.eWayBillNo),
      deliveryNote: text(d.deliveryNote),
      deliveryNoteDate: d.deliveryNoteDate || null,
      dispatchDocNo: text(d.dispatchDocNo),
      dispatchedThrough: text(d.dispatchedThrough),
      destination: text(d.destination),
      buyer: { name: d.buyerName.trim(), address: d.buyerAddress.trim(), gstin: d.buyerGstin.trim(), stateName: d.buyerState.trim() },
      placeOfSupply: text(d.placeOfSupply),
      lines,
      freightPaise: rupeesToPaise(d.freight) ?? 0,
      roundOffPaise: d.roundOff.trim() ? signedPaise(d.roundOff) : null,
    },
  };
}

/** What a list of purchase invoices comes to. */
export const purchaseSum = (rows: ReadonlyArray<{ taxablePaise: number; gstPaise: number; totalPaise: number }>) => ({
  invoices: rows.length,
  taxablePaise: rows.reduce((n, r) => n + r.taxablePaise, 0),
  gstPaise: rows.reduce((n, r) => n + r.gstPaise, 0),
  totalPaise: rows.reduce((n, r) => n + r.totalPaise, 0),
});
