import { COMPANY_EXPENSE_CATEGORIES, COMPANY_EXPENSE_LABELS, COST_KINDS, COST_LABELS, type CompanyReportDto, type CostAmounts, type FinanceReportDto, type ProfitFigures } from '@edhas/contracts';
import writeXlsxFile from 'write-excel-file/browser';
import { rupees } from '@/lib/xlsx';

/** Profit as a share of the sales it was worked out on; `null` when none have a cost. */
export const marginPercent = (f: ProfitFigures): number | null => (f.matchedSalesPaise > 0 ? Math.round((f.profitPaise / f.matchedSalesPaise) * 1000) / 10 : null);

/** The share of sales whose cost is known. */
export const coveragePercent = (f: ProfitFigures): number | null => (f.salesPaise > 0 ? Math.round((f.matchedSalesPaise / f.salesPaise) * 100) : null);

export const PENDING_REASON = { NO_BATCH: 'No batch on the invoice', NOT_PURCHASED: 'Batch not in purchases' } as const;

type Cell = string | number | null;
export interface Sheet {
  name: string;
  header: string[];
  rows: Cell[][];
}

const FIGURES = ['Sales', 'Sales with cost', 'Cost', 'Profit', 'Margin %', 'Cost pending', 'Units'];
const figures = (f: ProfitFigures): Cell[] => [rupees(f.salesPaise), rupees(f.matchedSalesPaise), rupees(f.costPaise), rupees(f.profitPaise), marginPercent(f), rupees(f.pendingSalesPaise), f.units];

export async function downloadSheets(sheets: Sheet[], filename: string): Promise<void> {
  const data = sheets.map((s) => ({
    sheet: s.name,
    data: [s.header.map((value) => ({ value, fontWeight: 'bold' as const })), ...s.rows.map((row) => row.map((v) => (v === null ? null : typeof v === 'number' ? { value: v, type: Number } : { value: v, type: String })))],
  }));
  await writeXlsxFile(data as never).toFile(filename);
}

/** One sheet per tab, money in rupees. */
export function reportSheets(r: FinanceReportDto): Sheet[] {
  const simple = (name: string, first: string, rows: FinanceReportDto['products']): Sheet => ({ name, header: [first, ...FIGURES], rows: rows.map((x) => [x.name, ...figures(x)]) });
  return [
    simple('Months', 'Month', r.months),
    simple('Products', 'Product', r.products),
    simple('Distributors', 'Distributor', r.distributors),
    { name: 'Invoices', header: ['Invoice no.', 'Date', 'Distributor', ...FIGURES], rows: r.invoices.map((x) => [x.invoiceNumber, x.date, x.distributorName, ...figures(x)]) },
    { name: 'Suppliers', header: ['Supplier', 'Bought', ...FIGURES], rows: r.suppliers.map((x) => [x.name, rupees(x.boughtPaise), ...figures(x)]) },
    simple('Employees', 'Employee', r.employees),
    { name: 'Cost pending', header: ['Invoice no.', 'Date', 'Distributor', 'Product', 'Batch', 'Units', 'Sales', 'Reason'], rows: r.pending.map((x) => [x.invoiceNumber, x.date, x.distributorName, x.productName, x.batchNo, x.units, rupees(x.salesPaise), PENDING_REASON[x.status]]) },
  ];
}

export interface StatementLine {
  label: string;
  paise: number;
  /** A total the lines above come to; the rest are taken away. */
  total?: boolean;
  /** A part of the line above, not taken away again. */
  part?: boolean;
}

/** Sales down to profit or loss, every line adding up. */
export function statement(r: CompanyReportDto): StatementLine[] {
  const t = r.totals;
  const s = t.split;
  const less = (label: string, paise: number): StatementLine => ({ label, paise: paise ? -paise : 0 });
  return [
    { label: 'Sales (without GST)', paise: t.salesPaise },
    less('Sales with no purchase cost yet (not counted)', t.pendingSalesPaise),
    less('Cost of goods sold', t.goodsPaise),
    { label: 'Product profit', paise: t.grossPaise, total: true },
    less('Salary: take-home', s.takeHomePaise),
    ...(s.bonusPaise ? [{ label: 'of which bonus and incentive', paise: s.bonusPaise, part: true }] : []),
    less('Salary: PF, ESI and other cuts', s.deductionsPaise),
    less('Salary: employer’s share', s.employerPaise),
    less('Travel allowance (TA)', s.taPaise),
    less('Daily allowance (DA)', s.daPaise),
    less('Other claims', s.claimsPaise),
    less('Doctor gifts', t.costs.GIFT),
    less('Doctor services', t.costs.SERVICE),
    less('Samples', t.costs.SAMPLE),
    ...COMPANY_EXPENSE_CATEGORIES.filter((c) => s.other[c]).map((c) => less(COMPANY_EXPENSE_LABELS[c], s.other[c])),
    { label: t.netPaise < 0 ? 'Loss' : 'Profit', paise: t.netPaise, total: true },
  ];
}

export interface StatementBlock {
  title: string;
  lines: StatementLine[];
  total: StatementLine;
}

/** The statement as four short columns for the screen; lines that are zero are left out. */
export function statementBlocks(r: CompanyReportDto): StatementBlock[] {
  const t = r.totals;
  const s = t.split;
  const block = (title: string, totalLabel: string, total: number, lines: Array<[string, number]>): StatementBlock => ({
    title,
    lines: lines.filter(([, paise]) => paise !== 0).map(([label, paise]) => ({ label, paise })),
    total: { label: totalLabel, paise: total, total: true },
  });
  return [
    block('Sales', 'Product profit', t.grossPaise, [['Sales (without GST)', t.salesPaise], ['No cost yet', -t.pendingSalesPaise], ['Goods cost', -t.goodsPaise]]),
    block('Salary and incentive', 'Total', t.costs.SALARY + t.costs.INCENTIVE, [['Incentives', t.costs.INCENTIVE], ['Take-home', s.takeHomePaise], ['PF, ESI and cuts', s.deductionsPaise], ['Employer’s share', s.employerPaise]]),
    block('Travel and claims', 'Total', t.costs.TADA, [['TA', s.taPaise], ['DA', s.daPaise], ['Other claims', s.claimsPaise]]),
    block('Doctors and company', 'Total', t.costs.GIFT + t.costs.SERVICE + t.costs.SAMPLE + t.costs.OTHER, [
      ['Doctor gifts', t.costs.GIFT],
      ['Doctor services', t.costs.SERVICE],
      ['Samples', t.costs.SAMPLE],
      ...COMPANY_EXPENSE_CATEGORIES.map((c): [string, number] => [COMPANY_EXPENSE_LABELS[c], s.other[c]]),
    ]),
  ];
}

/** Everything the company spent, the goods it sold included. */
export const totalCost = (r: CompanyReportDto): number => r.totals.goodsPaise + r.totals.expensesPaise;

export const doctorSpend = (d: CompanyReportDto['doctors'][number]): number => d.giftsPaise + d.servicesPaise + d.samplesPaise;

const costCells = (c: CostAmounts): Cell[] => COST_KINDS.map((k) => rupees(c[k]));
const costHeaders = COST_KINDS.map((k) => COST_LABELS[k]);

/** The whole page as sheets: statement, months, people, doctors, the product tables and every cost behind them. */
export function financeSheets(r: CompanyReportDto, sales: FinanceReportDto, bought: { invoices: number; taxablePaise: number; gstPaise: number; totalPaise: number }): Sheet[] {
  const [, ...productSheets] = reportSheets(sales).filter((s) => s.name !== 'Employees');
  return [
    {
      name: 'Statement',
      header: ['Line', 'Amount'],
      rows: [
        ...statement(r).map((l): Cell[] => [l.part ? `   ${l.label}` : l.label, rupees(l.paise)]),
        ['Total company cost (goods sold and expenses)', rupees(totalCost(r))],
        ['Salary still in draft (not counted)', rupees(r.draftSalaryPaise)],
        ['Gifts and services not yet given (not counted)', rupees(r.committedPaise)],
        ['Sample units with unknown cost', r.unknownSampleUnits],
        ['Purchase invoices (stock bought; not taken off the profit)', bought.invoices],
        ['Purchased without GST', rupees(bought.taxablePaise)],
        ['Purchase GST', rupees(bought.gstPaise)],
        ['Purchased with GST', rupees(bought.totalPaise)],
      ],
    },
    {
      name: 'Months',
      header: ['Month', 'Sales', 'No cost yet', 'Goods sold', 'Product profit', ...costHeaders, 'Total expenses', 'Profit or loss'],
      rows: r.months.map((m) => [m.month, rupees(m.salesPaise), rupees(m.pendingSalesPaise), rupees(m.goodsPaise), rupees(m.grossPaise), ...costCells(m.costs), rupees(m.expensesPaise), rupees(m.netPaise)]),
    },
    {
      name: 'People',
      header: ['Name', 'Salary', 'Incentive', 'TA', 'DA', 'Claims', 'Gifts', 'Services', 'Samples', 'Other', 'Total cost', 'Sales', 'No cost yet', 'Product profit', 'Profit or loss'],
      rows: r.employees.map((e) => [e.name, rupees(e.costs.SALARY), rupees(e.costs.INCENTIVE), rupees(e.taPaise), rupees(e.daPaise), rupees(e.claimsPaise), rupees(e.costs.GIFT), rupees(e.costs.SERVICE), rupees(e.costs.SAMPLE), rupees(e.costs.OTHER), rupees(e.expensesPaise), rupees(e.salesPaise), rupees(e.pendingSalesPaise), rupees(e.grossPaise), rupees(e.netPaise)]),
    },
    { name: 'Doctors', header: ['Doctor', 'Sales reported', 'Gifts', 'Services', 'Samples', 'Spent', 'Sales less spent'], rows: r.doctors.map((d) => [d.name, rupees(d.salesPaise), rupees(d.giftsPaise), rupees(d.servicesPaise), rupees(d.samplesPaise), rupees(doctorSpend(d)), rupees(d.salesPaise - doctorSpend(d))]) },
    ...productSheets,
    { name: 'Cost details', header: ['Type', 'Date or month', 'Employee', 'Details', 'Amount'], rows: r.details.map((d) => [COST_LABELS[d.kind], d.date, d.who, d.what, rupees(d.amountPaise)]) },
  ];
}

/** The months of the financial year starting in April of `year`, `YYYY-MM`. */
export const yearMonthsOf = (year: number): string[] => Array.from({ length: 12 }, (_, i) => `${i < 9 ? year : year + 1}-${String(((i + 3) % 12) + 1).padStart(2, '0')}`);
