import { describe, expect, it } from 'vitest';
import type { PurchaseInput } from '@edhas/contracts';
import type { NewPurchase, Purchase, PurchaseRepositoryPort, Supplier, SupplierRepositoryPort } from '../domain/purchase.js';
import { PurchasesUseCase } from './purchases.usecase.js';

const sampleSupplier = { id: 's1', name: 'SAMPLE SUPPLIER PVT. LTD.', gstin: '24AAAAA0000A1Z5', stateCode: '24', status: 'active' } as Supplier;
const kit = () => {
  const rows: Purchase[] = [];
  const purchases: PurchaseRepositoryPort = {
    list: async () => rows,
    findById: async (id) => rows.find((r) => r.id === id) ?? null,
    findByNumber: async (supplierId, n) => rows.find((r) => r.supplierId === supplierId && r.invoiceNumber === n) ?? null,
    create: async (p: NewPurchase) => {
      const row = { ...p, id: `p${rows.length + 1}`, attachment: null, updatedByName: null, updatedAt: null };
      rows.push(row);
      return row;
    },
    update: async (id, change) => Object.assign(rows.find((r) => r.id === id)!, change),
    remove: async (id) => void rows.splice(rows.findIndex((r) => r.id === id), 1),
  };
  const suppliers = { findById: async (id: string) => (id === 's1' ? sampleSupplier : null) } as unknown as SupplierRepositoryPort;
  const products = { getProduct: async (id: string) => (id === 'gone' ? null : { id, name: `Product ${id}`, hsn: '21069099' }) };
  const files = { upload: async () => ({ url: 'u', publicId: 'p' }), remove: async () => {} };
  return new PurchasesUseCase(purchases, suppliers, products, files, async () => 'Admin', { get: async () => { throw new Error('unused'); } });
};
const line = (productId: string, quantity: number, ratePaise: number) => ({ productId, hsn: '21069099', batchNo: 'B1', mfgMonth: '2026-12', expiryDate: '2028-05-31', packages: null, mrpPaise: null, quantity, freeQty: 0, ratePaise, gstPercent: 5 });
const input: PurchaseInput = {
  supplierId: 's1', invoiceNumber: 'SUP/26-27/167', invoiceDate: '2026-12-03', eWayBillNo: null, deliveryNote: null, deliveryNoteDate: null, dispatchDocNo: null, dispatchedThrough: 'DELHIVERY', destination: 'SILIGURI',
  buyer: { name: 'EDHAS PHARMA', address: 'Siliguri', gstin: '19AAHCE5668A1ZK', stateName: 'West Bengal' }, placeOfSupply: 'West Bengal',
  lines: [line('a', 504, 36700), line('b', 264, 12800), line('c', 264, 14300)], freightPaise: 0, roundOffPaise: null,
};

describe('purchase invoices', () => {
  it('works out the amounts on the server and keeps the supplier as they were', async () => {
    const saved = await kit().create({ id: 'u1' }, input);
    expect(saved.totals).toMatchObject({ taxablePaise: 25651200, gstPaise: 1282560, roundOffPaise: 40, totalPaise: 26933800, interState: true });
    expect(saved.lines.map((l) => [l.productName, l.amountPaise])).toEqual([['Product a', 18496800], ['Product b', 3379200], ['Product c', 3775200]]);
    expect(saved.supplier.name).toBe(sampleSupplier.name);
  });

  it('refuses the same number twice from one supplier, an unknown supplier and an unknown product', async () => {
    const use = kit();
    const first = await use.create({ id: 'u1' }, input);
    await expect(use.create({ id: 'u1' }, input)).rejects.toMatchObject({ statusCode: 409 });
    await expect(use.update({ id: 'u1' }, first.id, input)).resolves.toMatchObject({ updatedByName: 'Admin' });
    await expect(use.create({ id: 'u1' }, { ...input, supplierId: 'nope', invoiceNumber: 'x' })).rejects.toMatchObject({ statusCode: 400 });
    await expect(use.create({ id: 'u1' }, { ...input, invoiceNumber: 'y', lines: [line('gone', 1, 1)] })).rejects.toMatchObject({ statusCode: 400 });
  });
});
