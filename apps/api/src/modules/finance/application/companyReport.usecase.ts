import { COMPANY_EXPENSE_CATEGORIES, COMPANY_EXPENSE_LABELS, COST_KINDS, type CompanyExpenseCategory, type CompanyFigures, type CompanyReportDto, type CostAmounts, type CostKind, type CostSplit } from '@edhas/contracts';
import { monthRange } from '@/shared/time/businessTime.js';
import type { CompanyExpenseRepositoryPort, CostSourcesPort } from '../domain/companyCosts.js';
import { batchCosts, costLines } from '../domain/profit.js';
import type { PurchaseRepositoryPort } from '../domain/purchase.js';
import type { FinanceNamesPort, SalesLinesPort } from '../domain/salesPort.js';

const noCosts = (): CostAmounts => Object.fromEntries(COST_KINDS.map((k) => [k, 0])) as CostAmounts;
const noSplit = (): CostSplit => ({ takeHomePaise: 0, deductionsPaise: 0, employerPaise: 0, bonusPaise: 0, taPaise: 0, daPaise: 0, claimsPaise: 0, other: Object.fromEntries(COMPANY_EXPENSE_CATEGORIES.map((c) => [c, 0])) as Record<CompanyExpenseCategory, number> });
const noFigures = (): CompanyFigures => ({ salesPaise: 0, pendingSalesPaise: 0, goodsPaise: 0, grossPaise: 0, costs: noCosts(), expensesPaise: 0, netPaise: 0, split: noSplit() });
const noPerson = (id: string | null) => ({ id, costs: noCosts(), taPaise: 0, daPaise: 0, claimsPaise: 0, expensesPaise: 0, salesPaise: 0, pendingSalesPaise: 0, grossPaise: 0, netPaise: 0 });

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
  /** The parts of it, for the split. */
  parts?: Partial<Omit<CostSplit, 'other'>>;
  category?: CompanyExpenseCategory;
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

    // What each product was bought at, by purchase date, for valuing samples.
    const bought = new Map<string, Array<{ date: string; units: number; costPaise: number }>>();
    for (const p of purchases) {
      for (const b of batchCosts([p]).values()) bought.set(b.productId, [...(bought.get(b.productId) ?? []), { date: p.invoiceDate, units: b.units, costPaise: b.costPaise }]);
    }
    /** Average of what was bought up to that day, so a later purchase at a new price moves nothing; else the first one after. `null`: never bought. */
    const sampleCost = (productId: string, date: string, quantity: number): number | null => {
      const all = bought.get(productId) ?? [];
      let used = all.filter((x) => x.date <= date);
      if (used.length === 0) {
        const first = all.map((x) => x.date).sort()[0];
        used = all.filter((x) => x.date === first);
      }
      const units = used.reduce((n, x) => n + x.units, 0);
      return units === 0 ? null : Math.round((quantity * used.reduce((n, x) => n + x.costPaise, 0)) / units);
    };

    const costs: Cost[] = [];
    let draftSalaryPaise = 0;
    for (const r of source.runs) {
      // An older run may carry TA/DA, which is counted from the expenses themselves.
      const amountPaise = r.netPayablePaise + r.statutoryDeductionPaise + r.employerContributionPaise - r.expenseInRunPaise - r.incentivePaise;
      const parts = { takeHomePaise: r.netPayablePaise - r.expenseInRunPaise - r.incentivePaise, deductionsPaise: r.statutoryDeductionPaise, employerPaise: r.employerContributionPaise, bonusPaise: r.bonusPaise };
      if (r.status === 'FINALIZED') costs.push({ kind: 'SALARY', date: r.month, userId: r.userId, what: 'Salary', amountPaise, parts });
      else draftSalaryPaise += amountPaise;
    }
    for (const e of source.expenses) costs.push({ kind: 'TADA', date: e.month, userId: e.userId, what: 'TA, DA and claims', amountPaise: e.taPaise + e.daPaise + e.reimbursementPaise, parts: { taPaise: e.taPaise, daPaise: e.daPaise, claimsPaise: e.reimbursementPaise } });
    for (const i of source.incentives) costs.push({ kind: 'INCENTIVE', date: i.month, userId: i.userId, what: 'Sales incentive', amountPaise: i.amountPaise });
    for (const g of source.gifts) costs.push({ kind: 'GIFT', date: g.date, userId: g.userId, what: g.what, amountPaise: g.amountPaise });
    for (const s of source.services) costs.push({ kind: 'SERVICE', date: s.date, userId: s.userId, what: s.what, amountPaise: s.amountPaise });
    let unknownSampleUnits = 0;
    for (const s of source.samples.filter((x) => inRange(x.date))) {
      const amountPaise = sampleCost(s.productId, s.date, s.quantity);
      if (amountPaise === null) {
        unknownSampleUnits += s.quantity;
        continue;
      }
      const product = (await this.names.product(s.productId)) ?? '(removed)';
      costs.push({ kind: 'SAMPLE', date: s.date, userId: s.userId, what: `${product} × ${s.quantity}`, amountPaise });
    }
    for (const e of other) costs.push({ kind: 'OTHER', date: e.date, userId: null, what: [COMPANY_EXPENSE_LABELS[e.category], e.paidTo].filter(Boolean).join(' · '), amountPaise: e.amountPaise, category: e.category });

    const totals = noFigures();
    const months = new Map(monthsBetween(fromMonth, toMonth).map((month) => [month, { month, ...noFigures() }]));
    const employees = new Map<string | null, ReturnType<typeof noPerson>>();
    const employee = (id: string | null) => employees.get(id) ?? employees.set(id, noPerson(id)).get(id)!;

    for (const l of costLines(sales.filter((x) => inRange(x.date)), batches)) {
      for (const f of [totals, months.get(l.date.slice(0, 7))!]) {
        f.salesPaise += l.salesPaise;
        if (l.costPaise === null) f.pendingSalesPaise += l.salesPaise;
        else {
          f.goodsPaise += l.costPaise;
          f.grossPaise += l.salesPaise - l.costPaise;
        }
      }
      const e = employee(l.userId);
      e.salesPaise += l.salesPaise;
      if (l.costPaise === null) e.pendingSalesPaise += l.salesPaise;
      else e.grossPaise += l.salesPaise - l.costPaise;
    }

    const counted = costs.filter((c) => inRange(c.date) && c.amountPaise !== 0);
    for (const c of counted) {
      for (const f of [totals, months.get(c.date.slice(0, 7))!]) {
        f.costs[c.kind] += c.amountPaise;
        f.expensesPaise += c.amountPaise;
        for (const [key, v] of Object.entries(c.parts ?? {})) f.split[key as keyof Omit<CostSplit, 'other'>] += v;
        if (c.category) f.split.other[c.category] += c.amountPaise;
      }
      const e = employee(c.userId);
      e.taPaise += c.parts?.taPaise ?? 0;
      e.daPaise += c.parts?.daPaise ?? 0;
      e.claimsPaise += c.parts?.claimsPaise ?? 0;
      e.costs[c.kind] += c.amountPaise;
      e.expensesPaise += c.amountPaise;
    }
    for (const f of [totals, ...months.values(), ...employees.values()]) f.netPaise = f.grossPaise - f.expensesPaise;

    const doctors = new Map<string, { id: string; salesPaise: number; giftsPaise: number; servicesPaise: number; samplesPaise: number }>();
    const doctor = (id: string) => doctors.get(id) ?? doctors.set(id, { id, salesPaise: 0, giftsPaise: 0, servicesPaise: 0, samplesPaise: 0 }).get(id)!;
    for (const x of source.doctorSales) doctor(x.doctorId).salesPaise += x.salesPaise;
    for (const g of source.gifts.filter((x) => inRange(x.date))) doctor(g.doctorId).giftsPaise += g.amountPaise;
    for (const x of source.services.filter((y) => inRange(y.date))) doctor(x.doctorId).servicesPaise += x.amountPaise;
    for (const x of source.given.filter((y) => inRange(y.date))) {
      const amount = sampleCost(x.productId, x.date, x.quantity);
      if (amount) doctor(x.doctorId).samplesPaise += amount;
    }
    const doctorNames = new Map(await Promise.all([...doctors.keys()].map(async (id) => [id, (await this.names.doctor(id)) ?? '(removed)'] as const)));

    const ids = [...employees.keys()].filter((id): id is string => id !== null);
    const who = new Map(await Promise.all(ids.map(async (id) => [id, (await this.names.user(id)) ?? '(removed)'] as const)));
    const nameOf = (id: string | null) => (id === null ? 'Company' : who.get(id) ?? '(removed)');
    return {
      totals,
      months: [...months.values()],
      employees: [...employees.values()].map((e) => ({ ...e, name: nameOf(e.id) })).sort((a, b) => b.salesPaise - a.salesPaise || b.expensesPaise - a.expensesPaise),
      doctors: [...doctors.values()].map((d) => ({ ...d, name: doctorNames.get(d.id)! })).sort((a, b) => b.salesPaise - a.salesPaise || a.name.localeCompare(b.name)),
      details: counted.map((c) => ({ kind: c.kind, date: c.date, who: nameOf(c.userId), what: c.what, amountPaise: c.amountPaise })).sort((a, b) => b.date.localeCompare(a.date)),
      draftSalaryPaise,
      committedPaise: source.committedPaise,
      unknownSampleUnits,
    };
  }
}
