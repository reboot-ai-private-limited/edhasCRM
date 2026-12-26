import type { PurchaseDto } from '@edhas/contracts';
import { rupeesInWords } from '@/features/invoices/lib/invoices';

/** `1,84,968.00`: the Indian grouping, no currency sign, as the printed invoice has it. */
export const amount = (paise: number): string => new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(paise / 100);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** `3-Dec-26`. */
export const shortDate = (iso: string): string => `${Number(iso.slice(8, 10))}-${MONTHS[Number(iso.slice(5, 7)) - 1]}-${iso.slice(2, 4)}`;
/** `Dec-2026`. */
export const monthYear = (iso: string): string => `${MONTHS[Number(iso.slice(5, 7)) - 1]}-${iso.slice(0, 4)}`;

const words = (rupees: number): string => rupeesInWords(rupees * 100).replace(/ Rupees only$/, '').replace(/ and /g, ' ');
/** `INR Twelve Thousand Eight Hundred Twenty Five and Sixty paise Only`. */
export function inrWords(paise: number): string {
  const rupees = Math.floor(paise / 100);
  const rest = paise % 100;
  return `INR ${words(rupees)}${rest ? ` and ${words(rest)} paise` : ''} Only`;
}

/** Taxable value and tax for each HSN/SAC and rate: the table under the amount in words. */
export function hsnSummary(lines: PurchaseDto['lines']): Array<{ hsn: string; rate: number; taxablePaise: number; taxPaise: number }> {
  const rows = new Map<string, { hsn: string; rate: number; taxablePaise: number; taxPaise: number }>();
  for (const l of lines) {
    const key = `${l.hsn ?? ''}|${l.gstPercent}`;
    const row = rows.get(key) ?? { hsn: l.hsn ?? '', rate: l.gstPercent, taxablePaise: 0, taxPaise: 0 };
    row.taxablePaise += l.amountPaise;
    row.taxPaise = Math.round((row.taxablePaise * row.rate) / 100);
    rows.set(key, row);
  }
  return [...rows.values()];
}
