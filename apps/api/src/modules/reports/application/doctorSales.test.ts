import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { DoctorSalesReport, type DoctorSalesReportDeps } from './doctorSalesReport.js';
import { buildDoctorSalesWorkbook } from './doctorSalesXlsx.js';

const cost = { servicesPaise: 500, giftsPaise: 200, costPaise: 700 };
const doctor = { doctorId: 'd1', name: 'Dr A', specialty: 'GP', clinicName: 'City', area: 'Dinhata', qty: 3, amountPaise: 3000, cost, year: { ...cost, amountPaise: 5000 }, lines: [{ product: { id: 'p1', name: 'BN', sku: 'BN' }, qty: 3, ptsPaise: 1000, amountPaise: 3000, managerEdit: null }] };
const deps: DoctorSalesReportDeps = {
  sales: {
    readDoctorMonth: async (userId, month) => ({ userId, month, status: 'APPROVED', dueDate: '', doctors: [doctor], totals: { qty: 3, amountPaise: 3000, ...cost }, attachments: [], proofRequired: true }),
    listDoctorSales: async () => [{ userId: 'mr1', doctorId: 'd1', month: '2026-04', qty: 2, ptsPaise: 1000 }, { userId: 'mr1', doctorId: 'd1', month: '2026-05', qty: 3, ptsPaise: 1000 }],
    listDoctorCosts: async () => [],
  },
  identity: { getUserSummaries: async () => [{ id: 'mr1', name: 'Laxman Mandal', employeeCode: 'MR1' }], getDownline: async (id) => (id === 'asm' ? [{ id: 'mr1' }] : []), listFieldEmployees: async () => [{ id: 'mr1', hqId: 'h1' }], getEmploymentDetails: async () => ({ dateOfJoining: new Date('2026-01-10') }) },
  territory: { getHq: async () => ({ name: 'SILIGURI' }), getPlace: async () => ({ name: 'Dinhata' }) },
  master: { listActiveProducts: async () => [{ id: 'p1', name: 'BN', sku: 'BN', packSize: '400G', ptsPaise: 1000 }, { id: 'p2', name: 'Diabetic Mix', shortName: 'DM', sku: 'DM', packSize: '200G', ptsPaise: 2000 }],
    listAssignedDoctors: async () => [
      { id: 'd1', name: 'Dr A', specialty: 'GP', address: 'Main Road', placeId: 'pl1', mrfLakhs: 0.3 },
      { id: 'd2', name: 'Dr B', specialty: 'MS', address: '', placeId: 'pl1' },
    ],
    getDoctor: async () => null,
  },
  config: { get: async () => 'APRIL' },
};

describe('doctor-wise sales report', () => {
  const report = new DoctorSalesReport(deps);

  it('is refused for someone outside the reader’s team', async () => {
    await expect(report.read({ id: 'mr2', role: 'FIELD' }, '2026-05', 'mr1')).rejects.toThrow();
  });

  it('downloads a sheet an MR with every doctor, the year’s business, this month’s units and the cost', async () => {
    const file = await buildDoctorSalesWorkbook(await report.sheet({ id: 'asm', role: 'FIELD' }, '2026-05'));
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file as never);
    const ws = wb.worksheets[0]!;
    const values = (row: number) => Array.from({ length: 13 }, (_, i) => ws.getRow(row).getCell(i + 1).value);
    expect(values(8)).toEqual(['SL.NO.', 'Area / Road', 'Name of the Doctor', 'Speciality', 'MRF (In Lakhs)', "APR '26 Business", "MAY '26 Business", '400G', '200G', 'Services', 'Gifts', 'Total cost', 'Sales - Cost']);
    expect(ws.getCell('I7').value).toBe('DM');
    expect(values(9)).toEqual([1, 'Dinhata, Main Road', 'Dr A', 'GP', 0.3, 20, 30, 3, null, 0, 0, 0, 30]);
    expect(values(10).slice(0, 7)).toEqual([2, 'Dinhata', 'Dr B', 'MS', null, 0, 0]);
    expect(ws.getCell('C5').value).toBe('SILIGURI');
    // The report month is the highlighted column.
    expect(ws.getCell('G9').fill).toMatchObject({ fgColor: { argb: 'FFFFFF00' } });
    expect(ws.getCell('F9').fill).not.toMatchObject({ fgColor: { argb: 'FFFFFF00' } });
  });
});
