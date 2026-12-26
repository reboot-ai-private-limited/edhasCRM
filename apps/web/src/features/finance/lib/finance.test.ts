import { describe, expect, it } from 'vitest';
import { coveragePercent, marginPercent, statement, statementBlocks, yearMonthsOf } from './finance';

const f = { salesPaise: 20000, matchedSalesPaise: 15000, costPaise: 10000, profitPaise: 5000, pendingSalesPaise: 5000, units: 3 };

describe('finance figures', () => {
  it('margin is on the sales that have a cost; coverage is how much of sales that is', () => {
    expect(marginPercent(f)).toBe(33.3);
    expect(coveragePercent(f)).toBe(75);
    expect(marginPercent({ ...f, matchedSalesPaise: 0 })).toBeNull();
    expect(coveragePercent({ ...f, salesPaise: 0 })).toBeNull();
  });
});

describe('the statement', () => {
  it('comes down from sales to the profit or loss, line by line', () => {
    const split = { takeHomePaise: 100, deductionsPaise: 20, employerPaise: 30, bonusPaise: 10, taPaise: 5, daPaise: 5, claimsPaise: 0, other: { RENT: 40, COURIER: 0, UTILITIES: 0, OFFICE: 0, MARKETING: 0, PROFESSIONAL: 0, BANK: 0, OTHER: 0 } };
    const totals = { salesPaise: 1000, pendingSalesPaise: 200, goodsPaise: 500, grossPaise: 300, costs: { SALARY: 150, INCENTIVE: 0, TADA: 10, GIFT: 1, SERVICE: 2, SAMPLE: 3, OTHER: 40 }, expensesPaise: 206, netPaise: 94, split };
    const lines = statement({ totals } as never);
    const taken = lines.filter((l) => !l.total && !l.part).reduce((n, l) => n + l.paise, 0);
    expect(taken).toBe(94);
    expect(lines.at(-1)).toEqual({ label: 'Profit', paise: 94, total: true });
    const [sales, ...costs] = statementBlocks({ totals } as never);
    expect(sales!.total.paise - costs.reduce((n, b) => n + b.total.paise, 0)).toBe(94);
    // Zero lines are left out; each block's lines still come to its total.
    for (const b of [sales!, ...costs]) expect(b.lines.reduce((n, l) => n + l.paise, 0)).toBe(b.total.paise);
    expect(yearMonthsOf(2026).filter((_, i) => i === 0 || i === 8 || i === 11)).toEqual(['2026-04', '2026-12', '2027-03']);
  });
});
