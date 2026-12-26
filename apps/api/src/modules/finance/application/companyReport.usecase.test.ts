import { describe, expect, it } from 'vitest';
import type { CompanyExpenseRepositoryPort, CostSourcesPort } from '../domain/companyCosts.js';
import type { PurchaseRepositoryPort } from '../domain/purchase.js';
import type { FinanceNamesPort, SalesLinesPort } from '../domain/salesPort.js';
import { CompanyReportUseCase } from './companyReport.usecase.js';

const purchases = { list: async () => [{ supplierId: 's', totals: { taxablePaise: 1000, freightPaise: 0 }, lines: [{ productId: 'p', batchNo: 'B1', expiryDate: '2028-01-31', quantity: 10, freeQty: 0, amountPaise: 1000 }] }] } as unknown as PurchaseRepositoryPort;
const sale = (batchNo: string | null, salesPaise: number) => ({ orderId: 'o', invoiceNumber: '1', date: '2026-05-10', distributorId: 'd', userId: 'u', productId: 'p', batchNo, expiry: null, units: 5, salesPaise });
const sales: SalesLinesPort = async () => [sale('B1', 2000), sale(null, 700), { ...sale('B1', 900), date: '2026-03-31' }];
const expenses = { list: async () => [{ date: '2026-06-02', category: 'RENT', amountPaise: 100, paidTo: null }] } as unknown as CompanyExpenseRepositoryPort;
const names: FinanceNamesPort = { product: async () => 'Powder', distributor: async () => 'D', user: async () => 'Asha' };
const run = (status: 'DRAFT' | 'FINALIZED') => ({ userId: 'u', month: '2026-05', status, netPayablePaise: 1000, statutoryDeductionPaise: 120, employerContributionPaise: 130, expenseInRunPaise: 50 });
const sources: CostSourcesPort = async () => ({
  runs: [run('FINALIZED'), run('DRAFT')],
  expenses: [{ userId: 'u', month: '2026-05', taPaise: 30, daPaise: 20, reimbursementPaise: 0 }],
  gifts: [{ date: '2026-05-01', userId: null, what: 'Pen', amountPaise: 40 }, { date: '2026-02-01', userId: null, what: 'Old', amountPaise: 999 }],
  services: [],
  samples: [{ date: '2026-06-05', userId: 'u', productId: 'p', quantity: 2 }, { date: '2026-06-05', userId: 'u', productId: 'never', quantity: 3 }],
  committedPaise: 500,
});

describe('company profit and loss', () => {
  it('places each cost in its month and takes it off the profit on sales', async () => {
    const r = await new CompanyReportUseCase(purchases, expenses, sales, names, sources).report({ fromMonth: '2026-04', toMonth: '2026-06' });
    expect(r.months.map((m) => m.month)).toEqual(['2026-04', '2026-05', '2026-06']);
    // Sales without a cost are shown but not in the profit; March is outside.
    expect(r.totals).toMatchObject({ salesPaise: 2700, pendingSalesPaise: 700, goodsPaise: 500, grossPaise: 1500 });
    // Salary 1000 + 120 + 130 − 50 inside the run; drafts and out-of-range gifts left out; samples at 100 a unit.
    expect(r.totals.costs).toEqual({ SALARY: 1200, TADA: 50, GIFT: 40, SERVICE: 0, SAMPLE: 200, OTHER: 100 });
    expect(r.totals.netPaise).toBe(1500 - 1590);
    expect(r).toMatchObject({ draftSalaryPaise: 1200, committedPaise: 500, unknownSampleUnits: 3 });
    expect(r.employees.find((e) => e.id === null)).toMatchObject({ name: 'Company', expensesPaise: 140 });
  });
});
