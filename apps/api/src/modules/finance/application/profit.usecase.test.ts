import { describe, expect, it } from 'vitest';
import type { Purchase, PurchaseRepositoryPort } from '../domain/purchase.js';
import type { SaleLine } from '../domain/profit.js';
import { ProfitUseCase } from './profit.usecase.js';

const buy = (supplierId: string, freightPaise: number, ...lines: Array<[string, string, number, number, number]>) => {
  const built = lines.map(([productId, batchNo, quantity, freeQty, ratePaise]) => ({ productId, batchNo, quantity, freeQty, ratePaise, amountPaise: quantity * ratePaise, expiryDate: '2028-05-31' }));
  return { supplierId, supplier: { name: `Supplier ${supplierId}` }, invoiceDate: '2026-12-01', lines: built, totals: { taxablePaise: built.reduce((n, l) => n + l.amountPaise, 0), freightPaise } } as unknown as Purchase;
};
const sell = (over: Partial<SaleLine>): SaleLine => ({ orderId: 'o1', invoiceNumber: '1', date: '2026-12-05', distributorId: 'd', userId: 'u', productId: 'A', batchNo: 'AC 734C', expiry: '2028-05', units: 10, salesPaise: 10000, ...over });
const use = (purchases: Purchase[], sales: SaleLine[]) =>
  new ProfitUseCase({ list: async () => purchases } as unknown as PurchaseRepositoryPort, async () => sales, { product: async (id) => id, distributor: async (id) => id, doctor: async () => 'Dr', user: async (id) => id });

describe('product-sales profit', () => {
  it('costs a line at its own batch, matched whatever the spelling; free units bought and sold both count', async () => {
    // 100 + 20 free at ₹6 = ₹5 a unit.
    const report = await use([buy('s', 0, ['A', 'ac-734c', 100, 20, 600])], [sell({ units: 12 })]).report({});
    expect(report.totals).toMatchObject({ salesPaise: 10000, costPaise: 6000, profitPaise: 4000, pendingSalesPaise: 0 });
  });

  it('averages a batch bought twice, spreads freight, and splits it between the suppliers', async () => {
    const report = await use([buy('s1', 1000, ['A', 'AC734C', 10, 0, 400]), buy('s2', 0, ['A', 'AC734C', 30, 0, 600])], [sell({ units: 40, salesPaise: 40000 })]).report({});
    expect(report.totals.costPaise).toBe(23000);
    expect(report.suppliers.map((s) => [s.id, s.salesPaise, s.boughtPaise])).toEqual([['s2', 30000, 18000], ['s1', 10000, 4000]]);
    expect(report.suppliers.reduce((n, s) => n + s.costPaise, 0)).toBe(23000);
  });

  it('leaves a line with no batch, an unknown batch or another product’s batch out of profit', async () => {
    const report = await use([buy('s', 0, ['A', 'AC734C', 10, 0, 500])], [sell({}), sell({ batchNo: null }), sell({ batchNo: 'TYPO' }), sell({ productId: 'B' })]).report({});
    expect(report.totals).toMatchObject({ salesPaise: 40000, matchedSalesPaise: 10000, profitPaise: 5000, pendingSalesPaise: 30000 });
    expect(report.pending.map((p) => p.status).sort()).toEqual(['NOT_PURCHASED', 'NOT_PURCHASED', 'NO_BATCH']);
  });

  it('keeps to the range, and lists batches with what is left', async () => {
    const p = use([buy('s', 0, ['A', 'AC734C', 50, 0, 500])], [sell({}), sell({ date: '2026-11-30' })]);
    expect((await p.report({ from: '2026-12-01' })).totals.units).toBe(10);
    expect(await p.batches()).toEqual([{ productId: 'A', batchNo: 'AC734C', expiry: '2028-05', bought: 50, left: 30 }]);
  });
});
