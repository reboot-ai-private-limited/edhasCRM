import { COMPANY_EXPENSE_LABELS, COST_KINDS, type CompanyFigures, type CompanyReportDto, type CostAmounts, type CostKind } from '@edhas/contracts';
import { monthRange } from '@/shared/time/businessTime.js';
import type { CompanyExpenseRepositoryPort, CostSourcesPort } from '../domain/companyCosts.js';
import { batchCosts, costLines } from '../domain/profit.js';
import type { PurchaseRepositoryPort } from '../domain/purchase.js';
import type { FinanceNamesPort, SalesLinesPort } from '../domain/salesPort.js';

const noCosts = (): CostAmounts => Object.fromEntries(COST_KINDS.map((k) => [k, 0])) as CostAmounts;
const noFigures = (): CompanyFigures => ({ salesPaise: 0, pendingSalesPaise: 0, goodsPaise: 0, grossPaise: 0, costs: noCosts(), expensesPaise: 0, netPaise: 0 });

function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let [y, m] = from.split('-').map(Number) as [number, number]; out.length < 60; m === 12 ? ((y += 1), (m = 1)) : (m += 1)) {
    const month = `${y}-${String(m).padStart(2, '0')}`;
    if (month > to) break;
    out.push(month);
  }
  return out;
}

interface Cost {
  kind: CostKind;
  /** `YYYY-MM-DD`, or the month for salary and the TA/DA of a month. */
  date: string;
  userId: string | null;
  what: string;
  amountPaise: number;
}

/** Net profit = profit on product sales − what the company spent. Worked out when read; nothing is stored. */
export class CompanyReportUseCase {
  constructor(
    private readonly purchases: PurchaseRepositoryPort,
    private readonly expenses: CompanyExpenseRepositoryPort,
    private readonly sales: SalesLinesPort,
    private readonly names: FinanceNamesPort,
    private readonly sources: CostSourcesPort,
  ) {}

  async report({ fromMonth, toMonth }: { fromMonth: string; toMonth: string }): Promise<CompanyReportDto> {
    const range = { from: monthRange(fromMonth).from, to: monthRange(toMonth).to };
    const inRange = (date: string) => date.slice(0, 7) >= fromMonth && date.slice(0, 7) <= toMonth;
    const [purchases, sales, other, source] = await Promise.all([this.purchases.list({}), this.sales(), this.expenses.list(range), this.sources({ fromMonth, toMonth })]);
    const batches = batchCosts(purchases);

    // The average a unit of each product was bought at, for samples.
    const bought = new Map<string, { units: number; costPaise: number }>();
    for (const b of batches.values()) {
      const p = bought.get(b.productId) ?? { units: 0, costPaise: 0 };
      bought.set(b.productId, { units: p.units + b.units, costPaise: p.costPaise + b.costPaise });
    }

    const costs: Cost[] = [];
    let draftSalaryPaise = 0;
    for (const r of source.runs) {
      // An older run may carry TA/DA, which is counted from the expenses themselves.
      const amountPaise = r.netPayablePaise + r.statutoryDeductionPaise + r.employerContributionPaise - r.expenseInRunPaise;
      if (r.status === 'FINALIZED') costs.push({ kind: 'SALARY', date: r.month, userId: r.userId, what: 'Salary', amountPaise });
      else draftSalaryPaise += amountPaise;
    }
    for (const e of source.expenses) costs.push({ kind: 'TADA', date: e.month, userId: e.userId, what: 'TA, DA and claims', amountPaise: e.taPaise + e.daPaise + e.reimbursementPaise });
    for (const g of source.gifts) costs.push({ kind: 'GIFT', ...g });
    for (const s of source.services) costs.push({ kind: 'SERVICE', ...s });
    let unknownSampleUnits = 0;
    for (const s of source.samples.filter((x) => inRange(x.date))) {
      const p = bought.get(s.productId);
      if (!p || p.units === 0) {
        unknownSampleUnits += s.quantity;
        continue;
      }
      const product = (await this.names.product(s.productId)) ?? '(removed)';
      costs.push({ kind: 'SAMPLE', date: s.date, userId: s.userId, what: `${product} × ${s.quantity}`, amountPaise: Math.round((s.quantity * p.costPaise) / p.units) });
    }
    for (const e of other) costs.push({ kind: 'OTHER', date: e.date, userId: null, what: [COMPANY_EXPENSE_LABELS[e.category], e.paidTo].filter(Boolean).join(' · '), amountPaise: e.amountPaise });

    const totals = noFigures();
    const months = new Map(monthsBetween(fromMonth, toMonth).map((month) => [month, { month, ...noFigures() }]));
    const employees = new Map<string | null, { id: string | null; costs: CostAmounts; expensesPaise: number; grossPaise: number }>();
    const employee = (id: string | null) => employees.get(id) ?? employees.set(id, { id, costs: noCosts(), expensesPaise: 0, grossPaise: 0 }).get(id)!;

    for (const l of costLines(sales.filter((x) => inRange(x.date)), batches)) {
      for (const f of [totals, months.get(l.date.slice(0, 7))!]) {
        f.salesPaise += l.salesPaise;
        if (l.costPaise === null) f.pendingSalesPaise += l.salesPaise;
        else {
          f.goodsPaise += l.costPaise;
          f.grossPaise += l.salesPaise - l.costPaise;
        }
      }
      if (l.costPaise !== null) employee(l.userId).grossPaise += l.salesPaise - l.costPaise;
    }

    const counted = costs.filter((c) => inRange(c.date) && c.amountPaise !== 0);
    for (const c of counted) {
      for (const f of [totals, months.get(c.date.slice(0, 7))!]) {
        f.costs[c.kind] += c.amountPaise;
        f.expensesPaise += c.amountPaise;
      }
      const e = employee(c.userId);
      e.costs[c.kind] += c.amountPaise;
      e.expensesPaise += c.amountPaise;
    }
    for (const f of [totals, ...months.values()]) f.netPaise = f.grossPaise - f.expensesPaise;

    const ids = [...employees.keys()].filter((id): id is string => id !== null);
    const who = new Map(await Promise.all(ids.map(async (id) => [id, (await this.names.user(id)) ?? '(removed)'] as const)));
    const nameOf = (id: string | null) => (id === null ? 'Company' : who.get(id) ?? '(removed)');
    return {
      totals,
      months: [...months.values()],
      employees: [...employees.values()].map((e) => ({ ...e, name: nameOf(e.id) })).sort((a, b) => b.expensesPaise - a.expensesPaise),
      details: counted.map((c) => ({ kind: c.kind, date: c.date, who: nameOf(c.userId), what: c.what, amountPaise: c.amountPaise })).sort((a, b) => b.date.localeCompare(a.date)),
      draftSalaryPaise,
      committedPaise: source.committedPaise,
      unknownSampleUnits,
    };
  }
}
