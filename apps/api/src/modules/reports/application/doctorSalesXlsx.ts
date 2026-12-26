import ExcelJS from 'exceljs';
import type { DoctorSalesSheetModel } from './doctorSalesReport.js';

const SHORT = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const label = (m: string) => `${SHORT[Number(m.slice(5)) - 1]} '${m.slice(2, 4)}`;
const rupees = (paise: number) => paise / 100;
const THIN: Partial<ExcelJS.Borders> = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
const fill = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
// The colours of the company's own chart.
const TITLE_FILL = fill('FFFFCC99');
const YELLOW = fill('FFFFFF00');
const HEAD_FILL = fill('FF00CCFF');
const PRICE_FILL = fill('FF1F1F1F');
const BAND_FILL = fill('FFEAF6FF');
const TOTAL_FILL = fill('FFFFCC99');
const MONEY = '#,##0.00';
const HEAD_ROW = 8;
const FIXED = ['SL.NO.', 'Area / Road', 'Name of the Doctor', 'Speciality', 'MRF (In Lakhs)'];
const WIDTHS = [7, 28, 26, 12, 10];
const TAIL = ['Services', 'Gifts', 'Total cost', 'Sales - Cost'];

/** Whole months from joining to the end of the report month. */
const ageInMonths = (joined: Date, month: string) => Math.max((Number(month.slice(0, 4)) - joined.getUTCFullYear()) * 12 + Number(month.slice(5)) - 1 - joined.getUTCMonth(), 0);

/**
 * The company's "Customer wise & Hospital wise Secondary Business Chart" (2026-12-08): one sheet an MR — their details, then a row for every
 * doctor they hold with each month's business of the year (this month in yellow), this month's units by product, and what was spent.
 */
export async function buildDoctorSalesWorkbook(model: DoctorSalesSheetModel): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const used = new Set<string>();
  if (model.people.length === 0) wb.addWorksheet('Doctor sales').addRow([`No doctor-wise sales sent for ${label(model.month)}.`]);
  for (const { person, joinedOn, business, doctors } of model.people) {
    const sold = person.doctors.flatMap((d) => d.lines.map((l) => l.product));
    const gone = [...new Map(sold.filter((p) => !model.products.some((x) => x.id === p.id)).map((p) => [p.id, p])).values()];
    const products = [...model.products, ...gone.map((p) => ({ id: p.id, name: p.name, packSize: null, ptsPaise: null }))];
    let name = `${person.name} ${person.employeeCode}`.replace(/[\\/*?:[\]]/g, ' ').slice(0, 31).trim();
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${name.slice(0, 28)} ${i}`;
    used.add(name.toLowerCase());
    const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: HEAD_ROW, xSplit: FIXED.length }] });

    const firstMonth = FIXED.length + 1;
    const currentCol = FIXED.length + model.months.length;
    const firstProduct = currentCol + 1;
    const firstTail = firstProduct + products.length;
    const lastCol = firstTail + TAIL.length - 1;

    ws.addRow(['Customer wise & Hospital wise Secondary Business Chart']);
    ws.mergeCells(1, 1, 1, currentCol);
    Object.assign(ws.getCell(1, 1), { font: { bold: true, size: 14 }, fill: TITLE_FILL, alignment: { horizontal: 'center' } });
    const details: Array<[string, string | number]> = [
      ['Name of BE:', person.name],
      ['DOJ:', joinedOn ? joinedOn.toISOString().slice(0, 10).split('-').reverse().join('/') : ''],
      ['Age in company in months:', joinedOn ? ageInMonths(joinedOn, model.month) : ''],
      ['Name of H.Q.:', person.hqName],
      ['For the month of:', label(model.month)],
    ];
    for (const [title, value] of details) {
      const row = ws.addRow([title, '', value]);
      ws.mergeCells(row.number, 1, row.number, 2);
      ws.mergeCells(row.number, 3, row.number, 4);
      Object.assign(row.getCell(1), { font: { bold: true }, border: THIN });
      Object.assign(row.getCell(3), { font: { bold: true }, fill: YELLOW, border: THIN, alignment: { horizontal: 'left' } });
    }
    // PTS above each product column, then its short name, then the pack size in the heading row.
    const price = ws.getRow(HEAD_ROW - 2);
    const names = ws.addRow([]);
    products.forEach((p, i) => {
      Object.assign(price.getCell(firstProduct + i), { value: p.ptsPaise === null ? null : rupees(p.ptsPaise), numFmt: MONEY, font: { bold: true, color: { argb: 'FFFFFFFF' } }, fill: PRICE_FILL, border: THIN });
      names.getCell(firstProduct + i).value = p.name;
    });
    const head = ws.addRow([...FIXED, ...model.months.map((m) => `${label(m)} Business`), ...products.map((p) => p.packSize ?? ''), ...TAIL]);
    for (const row of [names, head]) {
      for (let col = row === names ? firstProduct : 1; col <= (row === names ? firstTail - 1 : lastCol); col++) {
        Object.assign(row.getCell(col), { font: { bold: true }, fill: col === currentCol ? YELLOW : HEAD_FILL, border: THIN, alignment: { wrapText: true, vertical: 'middle', horizontal: 'center' } });
      }
    }
    head.height = 32;

    const monthOf = new Map(person.doctors.map((d) => [d.doctorId, d]));
    const sums = new Array<number>(lastCol + 1).fill(0);
    doctors.forEach((d, i) => {
      const mine = monthOf.get(d.doctorId);
      const units = new Map((mine?.lines ?? []).map((l) => [l.product.id, l.qty]));
      const cost = d.servicesPaise + d.giftsPaise;
      const values = [
        i + 1,
        [d.area, d.address].filter(Boolean).join(', '),
        d.name,
        d.specialty,
        d.mrfLakhs,
        ...(business.get(d.doctorId) ?? model.months.map(() => 0)).map(rupees),
        ...products.map((p) => units.get(p.id) ?? null),
        rupees(d.servicesPaise),
        rupees(d.giftsPaise),
        rupees(cost),
        rupees((mine?.amountPaise ?? 0) - cost),
      ];
      const row = ws.addRow(values);
      for (let col = 1; col <= lastCol; col++) {
        const cell = row.getCell(col);
        cell.border = THIN;
        if (col === currentCol) cell.fill = YELLOW;
        else if (i % 2 === 1) cell.fill = BAND_FILL;
        if (col === 5 || (col >= firstMonth && col <= currentCol) || col >= firstTail) cell.numFmt = MONEY;
        if (col >= firstMonth) sums[col]! += Number(values[col - 1] ?? 0);
      }
      row.getCell(2).alignment = { wrapText: true, vertical: 'middle' };
    });

    const total = ws.addRow(['TOTAL VALUE']);
    ws.mergeCells(total.number, 1, total.number, FIXED.length);
    const last = HEAD_ROW + doctors.length;
    for (let col = 1; col <= lastCol; col++) {
      const cell = total.getCell(col);
      Object.assign(cell, { font: { bold: true }, fill: col === currentCol ? YELLOW : TOTAL_FILL, border: THIN });
      if (col < firstMonth || doctors.length === 0) continue;
      const letter = ws.getColumn(col).letter;
      cell.value = { formula: `SUM(${letter}${HEAD_ROW + 1}:${letter}${last})`, result: Math.round(sums[col]! * 100) / 100 };
      if (col <= currentCol || col >= firstTail) cell.numFmt = MONEY;
    }
    for (let col = 1; col <= lastCol; col++) ws.getColumn(col).width = WIDTHS[col - 1] ?? (col <= currentCol ? 14 : col < firstTail ? 10 : 13);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
