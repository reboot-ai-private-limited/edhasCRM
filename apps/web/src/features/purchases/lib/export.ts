import type { PurchaseRowDto } from '@edhas/contracts';
import { rupeesForCsv, toCsv } from '@/lib/csv';
import { rupees } from '@/lib/xlsx';
import { purchaseSum } from './draft';

export const PURCHASE_EXPORT_HEADER = ['Invoice no.', 'Date', 'Supplier', 'Units', 'Without GST (INR)', 'GST (INR)', 'Total (INR)'] as const;

/** The rows the list shows (search and month filters applied), as a CSV the Accountant opens in a spreadsheet. */
export function purchasesCsv(rows: readonly PurchaseRowDto[]): string {
  return toCsv(PURCHASE_EXPORT_HEADER, rows.map((r) => [r.invoiceNumber, r.invoiceDate, r.supplierName, r.units, rupeesForCsv(r.taxablePaise), rupeesForCsv(r.gstPaise), rupeesForCsv(r.totalPaise)]));
}

/** The same rows for Excel, with money as numbers (so the sheet adds up) and a totals row at the end. */
export function purchasesSheet(rows: readonly PurchaseRowDto[]): (string | number | null)[][] {
  const sum = purchaseSum(rows);
  const body = rows.map((r) => [r.invoiceNumber, r.invoiceDate, r.supplierName, r.units, rupees(r.taxablePaise), rupees(r.gstPaise), rupees(r.totalPaise)]);
  return [...body, ['Total', null, `${sum.invoices} invoice${sum.invoices === 1 ? '' : 's'}`, rows.reduce((n, r) => n + r.units, 0), rupees(sum.taxablePaise), rupees(sum.gstPaise), rupees(sum.totalPaise)]];
}

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const;

/** Rows whose invoice date falls in `year` (`all` = any) and `month` 1–12 (`all` = any). */
export function inPeriod<T extends { invoiceDate: string }>(rows: readonly T[], year: string, month: string): T[] {
  return rows.filter((r) => (year === 'all' || r.invoiceDate.slice(0, 4) === year) && (month === 'all' || Number(r.invoiceDate.slice(5, 7)) === Number(month)));
}

/** The file name stem for an export: `purchases-2026-12`, `purchases-2026`, `purchases-december` or `purchases`. */
export function purchasesFileStem(year: string, month: string): string {
  const m = month === 'all' ? '' : String(month).padStart(2, '0');
  return ['purchases', year === 'all' ? '' : year, m].filter(Boolean).join('-');
}
