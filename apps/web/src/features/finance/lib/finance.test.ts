import { describe, expect, it } from 'vitest';
import { coveragePercent, marginPercent } from './finance';

const f = { salesPaise: 20000, matchedSalesPaise: 15000, costPaise: 10000, profitPaise: 5000, pendingSalesPaise: 5000, units: 3 };

describe('finance figures', () => {
  it('margin is on the sales that have a cost; coverage is how much of sales that is', () => {
    expect(marginPercent(f)).toBe(33.3);
    expect(coveragePercent(f)).toBe(75);
    expect(marginPercent({ ...f, matchedSalesPaise: 0 })).toBeNull();
    expect(coveragePercent({ ...f, salesPaise: 0 })).toBeNull();
  });
});
