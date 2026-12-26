import { beforeEach, describe, expect, it } from 'vitest';
import type { DoctorSaleLine, DoctorSaleRepositoryPort, DoctorTeamReport, DoctorTeamReportRepositoryPort } from '../../domain/doctorSales.js';
import { SalesClock } from '../salesClock.js';
import { DOCTOR_SALES_KIND, EditDoctorSalesUseCase, makeDoctorSalesStatusHandler, ReadDoctorSalesUseCase, ReadDoctorTeamUseCase, SaveDoctorSalesUseCase, SubmitDoctorSalesUseCase, SubmitDoctorTeamUseCase, type DoctorSalesDeps } from './doctorSales.usecase.js';
import { ReadDoctorSalesSheetUseCase } from './doctorSales.usecase.js';
import { DeleteDoctorSalesMonthUseCase } from './deleteDoctorSalesMonth.usecase.js';
import { FakeMaster, FakeStock, FakeUsers } from './salesTestKit.js';

class FakeLines implements DoctorSaleRepositoryPort {
  rows: DoctorSaleLine[] = [];
  private mine = (userId: string, month: string) => this.rows.filter((r) => r.userId === userId && r.month === month);
  async replaceMonth(userId: string, month: string, lines: readonly { doctorId: string; productId: string; qty: number }[]) {
    this.rows = this.rows.filter((r) => !(r.userId === userId && r.month === month)).concat(lines.map((l) => ({ ...l, userId, month, ptsPaise: null, status: 'DRAFT' as const })));
  }
  async listByUser(userId: string, month: string) {
    return this.mine(userId, month).map((r) => ({ ...r }));
  }
  async listRange(f: Parameters<DoctorSaleRepositoryPort['listRange']>[0]) {
    return this.rows.filter((r) => r.month >= f.fromMonth && r.month <= f.toMonth && (!f.userIds || f.userIds.includes(r.userId)) && (f.statuses ?? ['APPROVED']).includes(r.status));
  }
  async setStatus(f: { userId: string; month: string }, from: readonly DoctorSaleLine['status'][], to: DoctorSaleLine['status']) {
    const hit = this.mine(f.userId, f.month).filter((r) => from.includes(r.status));
    for (const r of hit) r.status = to;
    return hit.length;
  }
  async freezePrices(userId: string, month: string, pts: ReadonlyMap<string, number | null>) {
    for (const r of this.mine(userId, month)) r.ptsPaise = pts.get(r.productId) ?? null;
  }
  async applyEdits(userId: string, month: string, edits: Parameters<DoctorSaleRepositoryPort['applyEdits']>[2]) {
    for (const e of edits) Object.assign(this.mine(userId, month).find((r) => r.doctorId === e.doctorId && r.productId === e.productId)!, { qty: e.qty, managerEdit: e.managerEdit });
    return edits.length;
  }
  async addLines(userId: string, month: string, add: Parameters<DoctorSaleRepositoryPort['addLines']>[2]) {
    this.rows.push(...add.map((l) => ({ ...l, userId, month })));
  }
  async deleteByUser(userId: string, month: string) {
    const n = this.mine(userId, month).length;
    this.rows = this.rows.filter((r) => !(r.userId === userId && r.month === month));
    return n;
  }
}
class FakeTeams implements DoctorTeamReportRepositoryPort {
  rows = new Map<string, DoctorTeamReport>();
  async find(u: string, m: string) {
    return this.rows.get(`${u}:${m}`) ?? null;
  }
  async save(r: DoctorTeamReport) {
    this.rows.set(`${r.userId}:${r.month}`, r);
  }
  async setStatus(f: { userId: string; month: string }, _from: unknown, to: DoctorTeamReport['status']) {
    const r = await this.find(f.userId, f.month);
    if (r) r.status = to;
  }
  async deleteByUser(u: string, m: string) {
    return this.rows.delete(`${u}:${m}`) ? 1 : 0;
  }
}

const MONTH = '2026-11';
const mr = { id: 'mr1', role: 'FIELD' as const };
const asm = { id: 'asm', role: 'FIELD' as const };
let deps: DoctorSalesDeps;
let lines: FakeLines;
let master: FakeMaster;
let settings: Record<string, string>;
let now: Date;
let requests: Map<string, { id: string; recordId: string; status: string; cycle: number; decidedAt: Date | null }>;
let proof: number;
/** Whether Admin lists doctor-wise sales under APPROVAL_AUTO_APPROVE_KINDS: the engine decides, not this module. */
let autoApproveOn: boolean;

beforeEach(() => {
  lines = new FakeLines();
  master = new FakeMaster();
  master.prices = { prod1: { pts: 1000 } };
  settings = { BUSINESS_TIMEZONE: 'Asia/Kolkata', DAY_START_TIME: '00:00', FY_START_MONTH: 'APRIL', FY_CLOSED_YEARS: 'NONE', MONTHLY_STOCK_DEADLINE_DAY: '5', DOCTOR_SALES_DEADLINE_DAY: '7', DOCTOR_SALES_PROOF_REQUIRED: 'true' };
  autoApproveOn = false;
  now = new Date('2026-12-07T10:00:00+05:30');
  requests = new Map();
  proof = 1;
  const config = { get: async (k: string) => settings[k] ?? '' };
  deps = {
    users: new FakeUsers(),
    master,
    doctors: { describe: async (id) => ({ name: id, specialty: 'GP', clinicName: null, area: 'Dinhata' }), isMine: async (_u, d) => d !== 'other', listMine: async () => ['doc1', 'doc2'] },
    costs: { list: async () => [{ doctorId: 'doc1', month: MONTH, servicesPaise: 500, giftsPaise: 200 }] },
    lines,
    teams: new FakeTeams(),
    files: { remove: async () => true, list: async () => Array.from({ length: proof }, () => ({ id: 'f', publicId: 'pub', url: 'u', fileName: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 1 })) } as unknown as DoctorSalesDeps['files'],
    stock: new FakeStock(),
    approvals: {
      submit: async (i: { recordId: string }) => {
        const r = { id: `req-${i.recordId}`, recordId: i.recordId, status: autoApproveOn ? 'APPROVED' : 'SUBMITTED', cycle: 1, decidedAt: null };
        requests.set(i.recordId, r);
        return r;
      },
      listForRecords: async (_k: string, ids: string[]) => ids.flatMap((id) => requests.get(id) ?? []),
      getForRecord: async (_k: string, id: string) => requests.get(id) ?? null,
      deleteForRecord: async (_k: string, id: string) => void requests.delete(id),
    } as unknown as DoctorSalesDeps['approvals'],
    transactions: { run: (fn) => fn({} as never) },
    clock: new SalesClock(config, () => now),
    config,
  };
});

const save = (qty = 3, doctorId = 'doc1') => new SaveDoctorSalesUseCase(deps).execute(mr, { month: MONTH, lines: [{ doctorId, productId: 'prod1', qty }] });
const submit = () => new SubmitDoctorSalesUseCase(deps).execute(mr, MONTH);
const approve = async () => {
  await makeDoctorSalesStatusHandler(lines, deps.teams)({ recordId: `mr1:${MONTH}`, status: 'APPROVED' }, {} as never);
  requests.get(`mr1:${MONTH}`)!.status = 'APPROVED';
};

describe(`doctor-wise sales (${DOCTOR_SALES_KIND})`, () => {
  it('takes only the MR’s own doctors, and only from an MR', async () => {
    await expect(save(1, 'other')).rejects.toMatchObject({ code: 'OUTLET_NOT_YOURS' });
    await expect(new SaveDoctorSalesUseCase(deps).execute(asm, { month: MONTH, lines: [] })).rejects.toMatchObject({ code: 'MR_ONLY' });
  });

  it('closes after the doctor-sales deadline day, not the stock one', async () => {
    await save();
    now = new Date('2026-12-08T10:00:00+05:30');
    await expect(submit()).rejects.toMatchObject({ code: 'MONTH_CLOSED' });
  });

  it('needs proof, waits for the manager, and keeps the price it was sent at', async () => {
    await save();
    proof = 0;
    await expect(submit()).rejects.toMatchObject({ code: 'ATTACHMENT_REQUIRED' });
    proof = 1;
    expect(await submit()).toMatchObject({ autoApproved: false });
    expect(lines.rows[0]!.status).toBe('PENDING');
    await expect(save()).rejects.toMatchObject({ code: 'SECONDARY_LOCKED' });
    master.prices = { prod1: { pts: 9999 } };
    const month = await new ReadDoctorSalesUseCase(deps).execute(mr, { userId: 'mr1', month: MONTH });
    expect(month.totals).toEqual({ qty: 3, amountPaise: 3000, servicesPaise: 500, giftsPaise: 200, costPaise: 700 });
    expect(month.doctors[0]).toMatchObject({ area: 'Dinhata', year: { amountPaise: 3000, costPaise: 700 } });
    expect(month.dueDate).toBe('2026-12-07');
  });

  it('sends without a file once proof is switched off', async () => {
    settings.DOCTOR_SALES_PROOF_REQUIRED = 'false';
    proof = 0;
    await save();
    expect(await submit()).toMatchObject({ sent: 1 });
  });

  it('lets a manager correct pending units, keeping the MR’s figure', async () => {
    await save();
    await submit();
    await new EditDoctorSalesUseCase(deps).execute(asm, { userId: 'mr1', month: MONTH, reason: 'typo', lines: [{ doctorId: 'doc1', productId: 'prod1', qty: 2 }] });
    expect(lines.rows[0]).toMatchObject({ qty: 2, managerEdit: { originalQty: 3 } });
  });

  it('is approved at once when the approval engine says so', async () => {
    autoApproveOn = true;
    await save();
    expect(await submit()).toMatchObject({ autoApproved: true });
    expect(lines.rows[0]!.status).toBe('APPROVED');
  });

  it('counts an approved MR report in the manager’s team total with nothing to send', async () => {
    const read = () => new ReadDoctorTeamUseCase(deps).execute(asm, { userId: 'asm', month: MONTH });
    await save();
    await submit();
    expect(await read()).toMatchObject({ status: 'NOT_SUBMITTED', approvedMrCount: 0, canSubmit: false, totals: { qty: 0 } });
    await approve();
    expect(await read()).toMatchObject({ status: 'APPROVED', approvedMrCount: 1, mrCount: 2, canSubmit: false, outOfDate: false, totals: { qty: 3, amountPaise: 3000 } });
    requests.get(`mr1:${MONTH}`)!.status = 'REJECTED';
    expect(await read()).toMatchObject({ status: 'NOT_SUBMITTED', totals: { qty: 0 } });
    await expect(new SubmitDoctorTeamUseCase().execute(asm, MONTH)).rejects.toThrow(/Not needed/);
  });
});

describe('a sent month stays locked', () => {
  it('is writable again after the deadline only while Admin has it reopened', async () => {
    await save();
    await submit();
    now = new Date('2027-01-20T10:00:00+05:30');
    const request = requests.get(`mr1:${MONTH}`)!;
    await expect(save(4)).rejects.toThrow();
    request.status = 'REOPENED';
    await makeDoctorSalesStatusHandler(lines, deps.teams)({ recordId: `mr1:${MONTH}`, status: 'REOPENED' }, {} as never);
    await expect(save(4)).resolves.toEqual({ saved: 1 });
  });
});

describe('Admin edit and delete (2026-12-15)', () => {
  const admin = { id: 'admin', role: 'ADMIN' as const };
  const edit = (actor: typeof admin | typeof asm, qty = 2) => new EditDoctorSalesUseCase(deps).execute(actor, { userId: 'mr1', month: MONTH, reason: 'typo', lines: [{ doctorId: 'doc1', productId: 'prod1', qty }] });
  const removed: string[] = [];
  const deleter = () => new DeleteDoctorSalesMonthUseCase(deps, { remove: async (id: string) => void removed.push(id) } as never);

  it('lets Admin correct an approved month, and nobody else', async () => {
    await save();
    await submit();
    await approve();
    await expect(edit(asm)).rejects.toMatchObject({ code: 'SECONDARY_NOT_PENDING' });
    expect(await edit(admin)).toEqual({ changed: 1 });
    expect(lines.rows[0]).toMatchObject({ qty: 2, status: 'APPROVED', managerEdit: { originalQty: 3, by: 'admin' } });
  });

  it('refuses an approved correction once the financial year is closed', async () => {
    await save();
    await submit();
    await approve();
    settings.FY_CLOSED_YEARS = '2026-27';
    await expect(edit(admin)).rejects.toBeDefined();
  });

  it('deletes the month, its request and the team snapshot, for Admin only', async () => {
    await save();
    await submit();
    await expect(deleter().execute(asm, { userId: 'mr1', month: MONTH })).rejects.toMatchObject({ code: 'ADMIN_ONLY' });
    await expect(deleter().preview(asm, { userId: 'mr1', month: MONTH })).rejects.toMatchObject({ code: 'ADMIN_ONLY' });
    expect(await deleter().preview(admin, { userId: 'mr1', month: MONTH })).toMatchObject({ doctors: 1, lines: 1, requestWaiting: true });
    expect(await deleter().execute(admin, { userId: 'mr1', month: MONTH })).toMatchObject({ doctors: 1, lines: 1, requestRemoved: true, files: 1 });
    expect(removed).toEqual(['pub']);
    expect(lines.rows).toHaveLength(0);
    expect(requests.size).toBe(0);
    await save();
    expect(lines.rows).toHaveLength(1);
  });

  it('will not delete a month that has not started', async () => {
    await expect(deleter().execute(admin, { userId: 'mr1', month: '2027-03' })).rejects.toMatchObject({ code: 'MONTH_NOT_STARTED' });
  });

  it('lets Admin add a figure the MR never sent, priced as the month was, and refuses a manager', async () => {
    master.prices = { prod1: { pts: 1000 }, prod2: { pts: 500 } };
    await save();
    await submit();
    await approve();
    const add = { doctorId: 'doc2', productId: 'prod1', qty: 4 };
    await expect(new EditDoctorSalesUseCase(deps).execute(asm, { userId: 'mr1', month: MONTH, reason: 'missed', lines: [add] })).rejects.toMatchObject({ code: 'INVALID_PAYLOAD' });
    expect(await new EditDoctorSalesUseCase(deps).execute(admin, { userId: 'mr1', month: MONTH, reason: '', lines: [add] })).toEqual({ changed: 1 });
    expect(lines.rows.find((r) => r.doctorId === 'doc2')).toMatchObject({ qty: 4, status: 'APPROVED', ptsPaise: 1000, managerEdit: { originalQty: 0, reason: 'Corrected by Admin' } });
    await expect(new EditDoctorSalesUseCase(deps).execute(admin, { userId: 'mr1', month: MONTH, reason: '', lines: [{ doctorId: 'other', productId: 'prod1', qty: 1 }] })).rejects.toMatchObject({ code: 'OUTLET_NOT_YOURS' });
  });

  it('still needs a reason from a manager', async () => {
    await save();
    await submit();
    await expect(new EditDoctorSalesUseCase(deps).execute(asm, { userId: 'mr1', month: MONTH, reason: ' ', lines: [{ doctorId: 'doc1', productId: 'prod1', qty: 1 }] })).rejects.toMatchObject({ code: 'ADJUSTMENT_NEEDS_REASON' });
  });

  it('gives Admin every held doctor and active product, 0 where nothing was sent', async () => {
    master.prices = { prod1: { pts: 1000 }, prod2: { pts: 500 } };
    await save();
    const sheet = await new ReadDoctorSalesSheetUseCase(deps).execute(admin, { userId: 'mr1', month: MONTH });
    expect(sheet.doctors.map((d) => d.doctorId)).toEqual(['doc1', 'doc2']);
    expect(sheet.doctors[0]!.qty).toEqual({ prod1: 3 });
    expect(sheet.products.map((p) => p.id)).toContain('prod1');
    await expect(new ReadDoctorSalesSheetUseCase(deps).execute(asm, { userId: 'mr1', month: MONTH })).rejects.toMatchObject({ code: 'ADMIN_ONLY' });
  });
});
