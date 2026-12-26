import type { FinanceReportDto, ProfitFigures } from '@edhas/contracts';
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
