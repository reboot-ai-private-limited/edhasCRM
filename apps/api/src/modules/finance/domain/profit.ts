import { batchKey, type CostStatus, type ProfitFigures } from '@edhas/contracts';
import type { Purchase } from './purchase.js';

/** One delivered line of a sale. */
export interface SaleLine {
  orderId: string;
  invoiceNumber: string | null;
  /** The invoice's day, `YYYY-MM-DD`. */
  date: string;
  distributorId: string;
  userId: string;
  productId: string;
  batchNo: string | null;
  /** `YYYY-MM`. */
  expiry: string | null;
  /** Supplied and free units: both cost money. */
  units: number;
  /** Without GST, after discounts. */
  salesPaise: number;
}

export interface BatchCost {
  productId: string;
  batchNo: string;
  /** `YYYY-MM`. */
  expiry: string;
  /** Units received, free ones included. */
  units: number;
  costPaise: number;
  /** Units received from each supplier. */
  suppliers: Map<string, number>;
}

const keyFor = (productId: string, batchNo: string) => `${productId}|${batchKey(batchNo)}`;

/**
 * What each batch of each product cost: the amount without GST plus its share (by amount) of the invoice's freight, over every unit received.
 * A batch bought more than once averages, weighted by units.
 */
export function batchCosts(purchases: ReadonlyArray<Pick<Purchase, 'supplierId' | 'lines' | 'totals'>>): Map<string, BatchCost> {
  const out = new Map<string, BatchCost>();
  for (const p of purchases) {
    for (const l of p.lines) {
      const units = l.quantity + l.freeQty;
      const freight = p.totals.taxablePaise > 0 ? (p.totals.freightPaise * l.amountPaise) / p.totals.taxablePaise : 0;
      const key = keyFor(l.productId, l.batchNo);
      const batch = out.get(key) ?? { productId: l.productId, batchNo: l.batchNo, expiry: l.expiryDate.slice(0, 7), units: 0, costPaise: 0, suppliers: new Map<string, number>() };
      batch.units += units;
      batch.costPaise += l.amountPaise + freight;
      batch.suppliers.set(p.supplierId, (batch.suppliers.get(p.supplierId) ?? 0) + units);
      out.set(key, batch);
    }
  }
  return out;
}

export interface CostedLine extends SaleLine {
  status: CostStatus;
  costPaise: number | null;
  batch: BatchCost | null;
}

/** A sold line costs what its own batch cost. No batch, or one never bought: no cost, and no guess. */
export function costLines(lines: ReadonlyArray<SaleLine>, batches: ReadonlyMap<string, BatchCost>): CostedLine[] {
  return lines.map((line) => {
    const batch = line.batchNo && batchKey(line.batchNo) ? (batches.get(keyFor(line.productId, line.batchNo)) ?? null) : null;
    if (!batch) return { ...line, status: line.batchNo && batchKey(line.batchNo) ? 'NOT_PURCHASED' : 'NO_BATCH', costPaise: null, batch: null };
    return { ...line, status: 'MATCHED', costPaise: Math.round((line.units * batch.costPaise) / batch.units), batch };
  });
}

export const noFigures = (): ProfitFigures => ({ salesPaise: 0, matchedSalesPaise: 0, costPaise: 0, profitPaise: 0, pendingSalesPaise: 0, units: 0 });

export function addTo(f: ProfitFigures, line: { salesPaise: number; units: number; costPaise: number | null }): void {
  f.salesPaise += line.salesPaise;
  f.units += line.units;
  if (line.costPaise === null) f.pendingSalesPaise += line.salesPaise;
  else {
    f.matchedSalesPaise += line.salesPaise;
    f.costPaise += line.costPaise;
    f.profitPaise += line.salesPaise - line.costPaise;
  }
}

/** Splits a matched line between the suppliers of its batch by units received; the last takes the odd paise. */
export function bySupplier(line: CostedLine): Array<{ supplierId: string; salesPaise: number; costPaise: number; units: number }> {
  if (!line.batch || line.costPaise === null) return [];
  const parts = [...line.batch.suppliers];
  let sales = line.salesPaise;
  let cost = line.costPaise;
  let units = line.units;
  return parts.map(([supplierId, received], i) => {
    const last = i === parts.length - 1;
    const share = received / line.batch!.units;
    const part = { supplierId, salesPaise: last ? sales : Math.round(line.salesPaise * share), costPaise: last ? cost : Math.round(line.costPaise! * share), units: last ? units : Math.round(line.units * share) };
    sales -= part.salesPaise;
    cost -= part.costPaise;
    units -= part.units;
    return part;
  });
}
