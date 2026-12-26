import type { PurchaseRowDto } from '@edhas/contracts';
import { describe, expect, it } from 'vitest';
import { inPeriod, purchasesCsv, purchasesFileStem, purchasesSheet } from './export';

const row = (over: Partial<PurchaseRowDto> = {}): PurchaseRowDto => ({ id: 'p1', invoiceNumber: 'NHPL/26-27/167', invoiceDate: '2026-12-05', supplierId: 's1', supplierName: 'Neivon, Pharma', units: 100, taxablePaise: 100_000, gstPaise: 5_000, totalPaise: 105_000, hasAttachment: false, ...over });

describe('purchase exports', () => {
  it('writes a CSV row per invoice with rupees to two places and a quoted supplier', () => {
    const lines = purchasesCsv([row()]).trimEnd().split('\r\n');
    expect(lines[0]).toBe('Invoice no.,Date,Supplier,Units,Without GST (INR),GST (INR),Total (INR)');
    expect(lines[1]).toBe('NHPL/26-27/167,2026-12-05,"Neivon, Pharma",100,1000.00,50.00,1050.00');
  });
  it('the Excel rows end with a totals row', () => {
    const sheet = purchasesSheet([row(), row({ id: 'p2', units: 50, taxablePaise: 50_000, gstPaise: 2_500, totalPaise: 52_500 })]);
    expect(sheet.at(-1)).toEqual(['Total', null, '2 invoices', 150, 1500, 75, 1575]);
  });
  it('filters by year and month, either or both', () => {
    const rows = [row(), row({ id: 'a', invoiceDate: '2026-11-30' }), row({ id: 'b', invoiceDate: '2027-01-02' })];
    expect(inPeriod(rows, 'all', 'all')).toHaveLength(3);
    expect(inPeriod(rows, '2026', 'all').map((r) => r.id)).toEqual(['p1', 'a']);
    expect(inPeriod(rows, 'all', '1').map((r) => r.id)).toEqual(['b']);
    expect(inPeriod(rows, '2026', '12').map((r) => r.id)).toEqual(['p1']);
  });
  it('names the file by its period', () => {
    expect(purchasesFileStem('2026', '12')).toBe('purchases-2026-12');
    expect(purchasesFileStem('all', 'all')).toBe('purchases');
  });
});
