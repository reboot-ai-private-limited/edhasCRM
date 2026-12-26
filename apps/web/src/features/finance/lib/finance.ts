import { COST_KINDS, COST_LABELS, type CompanyReportDto, type CostAmounts, type FinanceReportDto, type ProfitFigures } from '@edhas/contracts';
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

const costCells = (c: CostAmounts): Cell[] => COST_KINDS.map((k) => rupees(c[k]));
const costHeaders = COST_KINDS.map((k) => COST_LABELS[k]);

/** The company report as sheets: summary, months, employees and every cost behind them. */
export function companySheets(r: CompanyReportDto): Sheet[] {
  const t = r.totals;
  return [
    {
      name: 'Summary',
      header: ['Figure', 'Amount'],
      rows: [
        ['Sales', rupees(t.salesPaise)],
        ['Sales with no cost yet (not in profit)', rupees(t.pendingSalesPaise)],
        ['Cost of goods sold', rupees(t.goodsPaise)],
        ['Product profit', rupees(t.grossPaise)],
        ...COST_KINDS.map((k): Cell[] => [COST_LABELS[k], rupees(t.costs[k])]),
        ['Total expenses', rupees(t.expensesPaise)],
        ['Net profit', rupees(t.netPaise)],
        ['Salary still in draft (not counted)', rupees(r.draftSalaryPaise)],
        ['Gifts and services not yet given (not counted)', rupees(r.committedPaise)],
        ['Sample units with unknown cost', r.unknownSampleUnits],
      ],
    },
    {
      name: 'Months',
      header: ['Month', 'Sales', 'No cost yet', 'Goods sold', 'Product profit', ...costHeaders, 'Total expenses', 'Net profit'],
      rows: r.months.map((m) => [m.month, rupees(m.salesPaise), rupees(m.pendingSalesPaise), rupees(m.goodsPaise), rupees(m.grossPaise), ...costCells(m.costs), rupees(m.expensesPaise), rupees(m.netPaise)]),
    },
    { name: 'Employees', header: ['Employee', ...costHeaders, 'Total cost', 'Product profit'], rows: r.employees.map((e) => [e.name, ...costCells(e.costs), rupees(e.expensesPaise), rupees(e.grossPaise)]) },
    { name: 'Cost details', header: ['Type', 'Date or month', 'Employee', 'Details', 'Amount'], rows: r.details.map((d) => [COST_LABELS[d.kind], d.date, d.who, d.what, rupees(d.amountPaise)]) },
  ];
}
