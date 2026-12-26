import ExcelJS from 'exceljs';
import type { DoctorSalesSheetModel } from './doctorSalesReport.js';

const SHORT = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const label = (m: string) => `${SHORT[Number(m.slice(5)) - 1]} '${m.slice(2, 4)}`;
const rupees = (paise: number) => paise / 100;
const THIN: Partial<ExcelJS.Borders> = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
const HEAD_FILL: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCE6F1' } };
const TOTAL_FILL: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F2F2' } };
const HEAD_ROW = 8;

/** Whole months from joining to the end of the report month. */
const ageInMonths = (joined: Date, month: string) => Math.max((Number(month.slice(0, 4)) - joined.getUTCFullYear()) * 12 + Number(month.slice(5)) - 1 - joined.getUTCMonth(), 0);

/**
 * The company's "Customer wise & Hospital wise Secondary Business Chart" (2026-12-08): one sheet an MR — their details, then a row a doctor with
 * each month's business of the year, this month's units by product, and what was spent on the doctor.
 */
export async function buildDoctorSalesWorkbook(model: DoctorSalesSheetModel): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const used = new Set<string>();
  if (model.people.length === 0) wb.addWorksheet('Doctor sales').addRow([`No doctor-wise sales sent for ${label(model.month)}.`]);
  for (const { person, joinedOn, business } of model.people) {
    // Only the products this MR sold, in the company's product order.
    const sold = new Set(person.doctors.flatMap((d) => d.lines.map((l) => l.product.id)));
    const listed = model.products.filter((p) => sold.has(p.id));
    const gone = person.doctors.flatMap((d) => d.lines.map((l) => l.product)).filter((p) => sold.has(p.id) && !model.products.some((x) => x.id === p.id));
    const products = [...listed, ...[...new Map(gone.map((p) => [p.id, p])).values()].map((p) => ({ id: p.id, name: p.name, packSize: null, ptsPaise: null }))];
    let name = `${person.name} ${person.employeeCode}`.replace(/[\\/*?:[\]]/g, ' ').slice(0, 31).trim();
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${name.slice(0, 28)} ${i}`;
    used.add(name.toLowerCase());
    const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: HEAD_ROW, xSplit: 3 }] });

    const fixed = ['SL.NO.', 'Institution / Hospital / Clinic', 'Name of the Doctor', 'Speciality', 'Area'];
    const monthCols = model.months.map((m) => `${label(m)} Business`);
    const tail = ['Services', 'Gifts', 'Total cost', 'Sales - Cost'];
    const firstProduct = fixed.length + monthCols.length;
    ws.addRow(['Customer wise & Hospital wise Secondary Business Chart']).font = { bold: true, size: 14 };
    ws.addRow(['Name of BE:', '', person.name]);
    ws.addRow(['DOJ:', '', joinedOn ? joinedOn.toISOString().slice(0, 10).split('-').reverse().join('/') : '']);
    ws.addRow(['Age in company in months:', '', joinedOn ? ageInMonths(joinedOn, model.month) : '']);
    ws.addRow(['Name of H.Q.:', '', person.hqName]);
    const price = ws.addRow(['For the month of:', '', label(model.month)]);
    const names = ws.addRow([]);
    products.forEach((p, i) => {
      price.getCell(firstProduct + i + 1).value = p.ptsPaise === null ? null : rupees(p.ptsPaise);
      names.getCell(firstProduct + i + 1).value = p.name;
    });
    const head = ws.addRow([...fixed, ...monthCols, ...products.map((p) => p.packSize ?? ''), ...tail]);
    for (const row of [names, head]) row.eachCell((c) => Object.assign(c, { font: { bold: true }, fill: HEAD_FILL, border: THIN, alignment: { wrapText: true, vertical: 'middle' } }));

    // This month's doctors, then any with business earlier in the year but none now.
    person.doctors.forEach((d, i) => {
      const units = new Map(d.lines.map((l) => [l.product.id, l.qty]));
      const row = ws.addRow([i + 1, d.clinicName ?? '', d.name, d.specialty, d.area, ...(business.get(d.doctorId) ?? model.months.map(() => 0)).map(rupees), ...products.map((p) => units.get(p.id) ?? null), rupees(d.cost.servicesPaise), rupees(d.cost.giftsPaise), rupees(d.cost.costPaise), rupees(d.amountPaise - d.cost.costPaise)]);
      row.eachCell({ includeEmpty: true }, (c) => (c.border = THIN));
    });
    const first = HEAD_ROW + 1;
    const last = HEAD_ROW + person.doctors.length;
    const total = ws.addRow(['TOTAL VALUE']);
    for (let col = fixed.length + 1; col <= firstProduct + products.length + tail.length; col++) {
      const letter = ws.getColumn(col).letter;
      total.getCell(col).value = { formula: `SUM(${letter}${first}:${letter}${last})` };
    }
    total.eachCell({ includeEmpty: true }, (c) => Object.assign(c, { font: { bold: true }, fill: TOTAL_FILL, border: THIN }));
    ws.columns.forEach((c, i) => (c.width = i === 0 ? 8 : i === 1 || i === 2 ? 28 : 13));
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
