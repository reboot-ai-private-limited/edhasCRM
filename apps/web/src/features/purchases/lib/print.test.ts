import { describe, expect, it } from 'vitest';
import { amount, hsnSummary, inrWords, monthYear, shortDate } from './print';

describe('the printed purchase invoice', () => {
  it("writes figures and dates as on the supplier's invoice", () => {
    expect(amount(18496800)).toBe('1,84,968.00');
    expect(shortDate('2026-12-03')).toBe('3-Dec-26');
    expect(monthYear('2026-12')).toBe('Dec-2026');
    expect(inrWords(26933800)).toBe('INR Two Lakh Sixty Nine Thousand Three Hundred Thirty Eight Only');
    expect(inrWords(1282560)).toBe('INR Twelve Thousand Eight Hundred Twenty Five and Sixty paise Only');
  });

  it('sums tax by HSN and rate', () => {
    const line = (amountPaise: number) => ({ hsn: '21069099', gstPercent: 5, amountPaise }) as never;
    expect(hsnSummary([line(18496800), line(3379200), line(3775200)])).toEqual([{ hsn: '21069099', rate: 5, taxablePaise: 25651200, taxPaise: 1282560 }]);
  });
});
