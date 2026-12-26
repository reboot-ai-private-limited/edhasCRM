import type { ApprovalStatus } from '@/modules/approval/approval.public.js';
import type { DoctorSalesDoctorDto, DoctorSalesMonthDto, DoctorSalesTeamDto, DoctorSalesTotalsDto } from '@edhas/contracts';
import { parseBoolean, readConfig, type ConfigReader } from '@/shared/config/readConfig.js';
import type { TransactionContext, TransactionRunnerPort } from '@/shared/db/transaction.port.js';
import { logger } from '@/shared/logging/logger.js';
import { addDays, daysInMonth, formatCalendarDate, parseCalendarMonth } from '@/shared/time/businessTime.js';
import type { SalesApprovalsPort } from '../../domain/approvals.port.js';
import type { DoctorCostPort, DoctorDirectoryPort, DoctorSaleEdit, DoctorSaleInput, DoctorSaleLine, DoctorSaleRepositoryPort, DoctorTeamLine, DoctorTeamReportRepositoryPort, DoctorTeamSource } from '../../domain/doctorSales.js';
import type { FieldMasterDataPort } from '../../domain/fieldMasterData.port.js';
import type { MonthlyStockRepositoryPort } from '../../domain/monthlyStock.repository.port.js';
import type { SalesLateGate } from '../../domain/salesLateGate.port.js';
import type { SecondaryAttachmentRepositoryPort } from '../../domain/secondaryAttachment.repository.port.js';
import { STOCK_CODES, StockRefusal } from '../../domain/stockRefusal.js';
import type { DirectoryUser, UserDirectoryPort } from '../../domain/userDirectory.port.js';
import type { Actor } from '../outletAccess.js';
import type { SalesClock } from '../salesClock.js';
import { assertMayAct, assertMonthOpenForEntry } from './employeeAccess.js';
import { mrReportRecordId, parseSecondaryRecord, teamReportRecordId } from './secondaryApproval.js';
import { monthStatusOf } from './secondarySummary.js';
import { assertMr } from './secondaryStock.usecase.js';

/** The approval kind: an MR's month (`mrId:month`) or a manager's team report (`managerId:month:team`), both decided by the submitter's manager. */
export const DOCTOR_SALES_KIND = 'DOCTOR_SALES';
const MAX_QTY = 100_000_000;

export interface DoctorSalesDeps {
  users: UserDirectoryPort;
  master: FieldMasterDataPort;
  doctors: DoctorDirectoryPort;
  costs: DoctorCostPort;
  lines: DoctorSaleRepositoryPort;
  teams: DoctorTeamReportRepositoryPort;
  files: SecondaryAttachmentRepositoryPort;
  stock: MonthlyStockRepositoryPort;
  approvals: SalesApprovalsPort;
  transactions: TransactionRunnerPort;
  clock: SalesClock;
  config: ConfigReader;
  late?: SalesLateGate | undefined;
}

/** The month is open to this person by the doctor-sales deadline day; a late permission for secondary sales opens it too. */
export async function assertDoctorMonthOpen(d: Pick<DoctorSalesDeps, 'clock' | 'stock' | 'config' | 'late'>, actor: Actor, month: string, userId: string): Promise<void> {
  await assertMonthOpenForEntry(d, actor, month, userId, await d.clock.doctorSalesDeadlineDay());
}

async function dueDateOf(clock: SalesClock, month: string): Promise<string> {
  const { year, month: m } = parseCalendarMonth(month);
  return addDays(formatCalendarDate({ year, month: m, day: daysInMonth(year, m) }), await clock.doctorSalesDeadlineDay());
}

const MONTH_NAMES = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
/** The first month of the financial year `month` is in. */
export async function yearStartOf(config: ConfigReader, month: string): Promise<string> {
  const start = Math.max(MONTH_NAMES.indexOf(await config.get('FY_START_MONTH').then((v) => v ?? 'APRIL')), 0) + 1;
  const { year, month: m } = parseCalendarMonth(month);
  return `${m >= start ? year : year - 1}-${String(start).padStart(2, '0')}`;
}

interface Row {
  doctorId: string;
  productId: string;
  qty: number;
  ptsPaise: number | null;
  amountPaise?: number;
  managerEdit?: DoctorSaleLine['managerEdit'];
}

/**
 * Rows by doctor and product, each doctor with this month's cost and the year so far. `yearRows` are the approved lines from the start of the
 * year up to the month before; this month adds what is shown.
 */
async function summarise(d: DoctorSalesDeps, month: string, rows: readonly Row[], yearRows: readonly DoctorSaleLine[]): Promise<{ doctors: DoctorSalesDoctorDto[]; totals: DoctorSalesTotalsDto }> {
  const doctorIds = [...new Set(rows.map((r) => r.doctorId))];
  const productIds = [...new Set(rows.map((r) => r.productId))];
  const products = new Map((await Promise.all(productIds.map((id) => d.master.getProduct(id)))).flatMap((p) => (p ? [[p.id, p] as const] : [])));
  const editors = [...new Set(rows.flatMap((r) => (r.managerEdit ? [r.managerEdit.by] : [])))];
  const editorName = new Map(editors.length ? (await d.users.namePeople(editors)).map((p) => [p.id, p.name]) : []);
  const costs = doctorIds.length ? await d.costs.list(doctorIds) : [];
  const from = await yearStartOf(d.config, month);
  const costOf = (doctorId: string, first: string) => {
    const mine = costs.filter((c) => c.doctorId === doctorId && c.month >= first && c.month <= month);
    const servicesPaise = mine.reduce((n, c) => n + c.servicesPaise, 0);
    const giftsPaise = mine.reduce((n, c) => n + c.giftsPaise, 0);
    return { servicesPaise, giftsPaise, costPaise: servicesPaise + giftsPaise };
  };
  const doctors = await Promise.all(
    doctorIds.map(async (doctorId): Promise<DoctorSalesDoctorDto> => {
      const lines = rows
        .filter((r) => r.doctorId === doctorId)
        .map((r) => {
          const p = products.get(r.productId);
          const ptsPaise = r.ptsPaise ?? p?.ptsPaise ?? null;
          return {
            product: { id: r.productId, name: p?.name ?? '(removed)', sku: p?.sku ?? '' },
            qty: r.qty,
            ptsPaise,
            amountPaise: r.amountPaise ?? r.qty * (ptsPaise ?? 0),
            managerEdit: r.managerEdit ? { by: { id: r.managerEdit.by, name: editorName.get(r.managerEdit.by) ?? '(removed)' }, at: r.managerEdit.at.toISOString(), reason: r.managerEdit.reason, originalQty: r.managerEdit.originalQty } : null,
          };
        });
      const amountPaise = lines.reduce((n, l) => n + l.amountPaise, 0);
      const earlier = yearRows.filter((r) => r.doctorId === doctorId).reduce((n, r) => n + r.qty * (r.ptsPaise ?? 0), 0);
      return { doctorId, ...(await d.doctors.describe(doctorId)), qty: lines.reduce((n, l) => n + l.qty, 0), amountPaise, cost: costOf(doctorId, month), year: { ...costOf(doctorId, from), amountPaise: earlier + amountPaise }, lines };
    }),
  );
  doctors.sort((a, b) => a.name.localeCompare(b.name));
  const totals = doctors.reduce<DoctorSalesTotalsDto>(
    (t, x) => ({ qty: t.qty + x.qty, amountPaise: t.amountPaise + x.amountPaise, servicesPaise: t.servicesPaise + x.cost.servicesPaise, giftsPaise: t.giftsPaise + x.cost.giftsPaise, costPaise: t.costPaise + x.cost.costPaise }),
    { qty: 0, amountPaise: 0, servicesPaise: 0, giftsPaise: 0, costPaise: 0 },
  );
  return { doctors, totals };
}

/** Approved lines of this financial year before `month`. */
async function earlierThisYear(d: DoctorSalesDeps, month: string, userIds: string[]): Promise<DoctorSaleLine[]> {
  const fromMonth = await yearStartOf(d.config, month);
  const toMonth = addDays(`${month}-01`, -1).slice(0, 7);
  return fromMonth <= toMonth && userIds.length ? d.lines.listRange({ fromMonth, toMonth, userIds }) : [];
}

/** The MR saves their month as a draft: the doctors added, each with units per product. Saving again replaces it, so a replay is harmless. */
export class SaveDoctorSalesUseCase {
  constructor(private readonly d: DoctorSalesDeps) {}

  async execute(actor: Actor, input: { month: string; lines: DoctorSaleInput[] }): Promise<{ saved: number }> {
    await assertMr(this.d.users, actor);
    await assertDoctorMonthOpen(this.d, actor, input.month, actor.id);
    for (const l of input.lines) if (!Number.isInteger(l.qty) || l.qty < 0 || l.qty > MAX_QTY) throw new StockRefusal(STOCK_CODES.invalidPayload, 'Quantities are whole units.');
    const mine = await this.d.lines.listByUser(actor.id, input.month);
    const held = mine.find((r) => r.status === 'PENDING' || r.status === 'APPROVED');
    if (held) throw new StockRefusal(STOCK_CODES.secondaryLocked, `This month is ${held.status === 'PENDING' ? 'waiting for approval' : 'approved'}. Withdraw it, or ask your manager to reopen it, before changing it.`);
    const lines = input.lines.filter((l) => l.qty > 0);
    // A doctor already in the month stays editable even if it has since been given to someone else.
    const already = new Set(mine.map((r) => r.doctorId));
    for (const id of new Set(lines.map((l) => l.doctorId))) if (!already.has(id) && !(await this.d.doctors.isMine(actor.id, id))) throw new StockRefusal(STOCK_CODES.outletNotYours, 'That doctor is not assigned to you.');
    for (const id of new Set(lines.map((l) => l.productId))) if (!(await this.d.master.getProduct(id))) throw new StockRefusal(STOCK_CODES.productNotFound, 'A product in the list does not exist.');
    await this.d.transactions.run((ctx) => this.d.lines.replaceMonth(actor.id, input.month, lines, ctx));
    return { saved: lines.length };
  }
}

const proofRequired = (config: ConfigReader): Promise<boolean> => readConfig(config, 'DOCTOR_SALES_PROOF_REQUIRED', parseBoolean);

/** The MR sends the month: prices are frozen and it goes to their manager, or is approved at once when Admin lists doctor-wise sales under “no approver”. */
export class SubmitDoctorSalesUseCase {
  constructor(private readonly d: DoctorSalesDeps) {}

  async execute(actor: Actor, month: string): Promise<{ requestId: string; sent: number; autoApproved: boolean }> {
    await assertMr(this.d.users, actor);
    await assertDoctorMonthOpen(this.d, actor, month, actor.id);
    const open = (await this.d.lines.listByUser(actor.id, month)).filter((r) => r.status === 'DRAFT' || r.status === 'REJECTED');
    if (open.length === 0) throw new StockRefusal(STOCK_CODES.secondaryNothingToSend, 'There are no doctor sales to send for this month.');
    if ((await proofRequired(this.d.config)) && (await this.d.files.list(actor.id, month, 'DOCTOR')).length === 0) throw new StockRefusal(STOCK_CODES.attachmentRequired, 'Attach at least one file as proof before you submit.');
    const pts = new Map<string, number | null>();
    for (const id of new Set(open.map((r) => r.productId))) pts.set(id, (await this.d.master.getProduct(id))?.ptsPaise ?? null);
    return this.d.transactions.run(async (ctx) => {
      await this.d.lines.freezePrices(actor.id, month, pts, ctx);
      const request = await this.d.approvals.submit({ kind: DOCTOR_SALES_KIND, recordId: mrReportRecordId(actor.id, month), submitterId: actor.id }, ctx);
      const autoApproved = request.status === 'APPROVED';
      const sent = await this.d.lines.setStatus({ userId: actor.id, month }, ['DRAFT', 'REJECTED'], autoApproved ? 'APPROVED' : 'PENDING', ctx);
      return { requestId: request.id, sent, autoApproved };
    });
  }
}

/** The manager above (or Admin) corrects units while the month waits for approval; a reason is required and the MR's figure is kept. */
export class EditDoctorSalesUseCase {
  constructor(private readonly d: DoctorSalesDeps) {}

  async execute(actor: Actor, input: { userId: string; month: string; reason: string; lines: DoctorSaleInput[] }): Promise<{ changed: number }> {
    await assertMayAct(this.d.users, actor, input.userId);
    if (actor.id === input.userId) throw new StockRefusal(STOCK_CODES.notYourTeam, 'You change your own figures by saving them, not through a manager correction.');
    const reason = input.reason.trim();
    if (reason.length < 3) throw new StockRefusal(STOCK_CODES.adjustmentNeedsReason, 'Say why you are changing the figures.');
    const rows = await this.d.lines.listByUser(input.userId, input.month);
    const at = this.d.clock.now();
    const edits: DoctorSaleEdit[] = [];
    for (const l of input.lines) {
      if (!Number.isInteger(l.qty) || l.qty < 0 || l.qty > MAX_QTY) throw new StockRefusal(STOCK_CODES.invalidPayload, 'Quantities are whole units.');
      const row = rows.find((r) => r.doctorId === l.doctorId && r.productId === l.productId);
      if (!row) throw new StockRefusal(STOCK_CODES.invalidPayload, 'That doctor and product was not sent by the MR, so it cannot be corrected.');
      if (row.status !== 'PENDING') throw new StockRefusal(STOCK_CODES.secondaryNotPending, 'Only figures waiting for approval can be corrected.');
      if (row.qty !== l.qty) edits.push({ ...l, managerEdit: { by: actor.id, at, reason, originalQty: row.managerEdit?.originalQty ?? row.qty } });
    }
    if (edits.length === 0) return { changed: 0 };
    const changed = await this.d.transactions.run((ctx) => this.d.lines.applyEdits(input.userId, input.month, edits, ctx));
    logger.info({ audit: 'doctorsales.manager_edited', by: actor.id, userId: input.userId, month: input.month, reason, changed }, 'a manager corrected doctor sales before approving');
    return { changed };
  }
}

/** One MR's month: for the MR, the managers above, or Admin. */
export class ReadDoctorSalesUseCase {
  constructor(private readonly d: DoctorSalesDeps) {}

  async execute(actor: Actor, input: { userId: string; month: string }): Promise<DoctorSalesMonthDto> {
    // The office also reads someone who has since left.
    if (actor.role !== 'ADMIN') await assertMayAct(this.d.users, actor, input.userId);
    const rows = await this.d.lines.listByUser(input.userId, input.month);
    const status = monthStatusOf(rows.map((r) => r.status));
    // A draft is valued at today's PTS; a sent month at the price frozen then.
    const priced = rows.map((r) => (r.status === 'DRAFT' ? { ...r, ptsPaise: null } : r));
    const { doctors, totals } = await summarise(this.d, input.month, priced, await earlierThisYear(this.d, input.month, [input.userId]));
    const files = await this.d.files.list(input.userId, input.month, 'DOCTOR');
    return { userId: input.userId, month: input.month, status, dueDate: await dueDateOf(this.d.clock, input.month), proofRequired: await proofRequired(this.d.config), doctors, totals, attachments: files.map((f) => ({ id: f.id, url: f.url, fileName: f.fileName, mimeType: f.mimeType, sizeBytes: f.sizeBytes })) };
  }
}

interface TeamBuild {
  mrs: DirectoryUser[];
  sources: DoctorTeamSource[];
  lines: DoctorTeamLine[];
  approvedMrCount: number;
}

/** Every MR below the manager, each one's report, and the approved lines added up by doctor and product. */
export async function buildDoctorTeam(d: DoctorSalesDeps, managerId: string, month: string): Promise<TeamBuild> {
  const mrs: DirectoryUser[] = [];
  for (const u of (await d.users.getDownline(managerId)).filter((x) => x.role === 'FIELD' && x.status === 'active')) if ((await d.users.getDownline(u.id)).length === 0) mrs.push(u);
  const requests = mrs.length ? await d.approvals.listForRecords(DOCTOR_SALES_KIND, mrs.map((u) => mrReportRecordId(u.id, month))) : [];
  const requestOf = new Map(requests.map((r) => [r.recordId, r]));
  const approvedIds = mrs.filter((u) => requestOf.get(mrReportRecordId(u.id, month))?.status === 'APPROVED').map((u) => u.id);
  const rows = approvedIds.length ? await d.lines.listRange({ fromMonth: month, toMonth: month, userIds: approvedIds }) : [];
  const sources = mrs.map((u): DoctorTeamSource => {
    const request = requestOf.get(mrReportRecordId(u.id, month));
    const mine = rows.filter((r) => r.userId === u.id);
    return { recordId: mrReportRecordId(u.id, month), requestId: request?.id ?? null, cycle: request?.cycle ?? 0, status: request?.status ?? 'NOT_SUBMITTED', decidedAt: request?.decidedAt ?? null, mrUserId: u.id, name: u.name, employeeCode: u.employeeCode, qty: mine.reduce((n, r) => n + r.qty, 0), amountPaise: mine.reduce((n, r) => n + r.qty * (r.ptsPaise ?? 0), 0) };
  });
  const sums = new Map<string, DoctorTeamLine>();
  for (const r of rows) {
    const k = `${r.doctorId}|${r.productId}`;
    const cur = sums.get(k) ?? { doctorId: r.doctorId, productId: r.productId, qty: 0, amountPaise: 0 };
    cur.qty += r.qty;
    cur.amountPaise += r.qty * (r.ptsPaise ?? 0);
    sums.set(k, cur);
  }
  return { mrs, sources, lines: [...sums.values()], approvedMrCount: approvedIds.length };
}

/** Which approved MR reports a build rests on; a different set means a sent team report is out of date. */
const signature = (sources: readonly DoctorTeamSource[]): string =>
  sources
    .filter((s) => s.status === 'APPROVED')
    .map((s) => `${s.recordId}|${s.requestId}|${s.cycle}`)
    .sort()
    .join(',');

/** The manager sends the team's month to their own manager (Admin if none). */
export class SubmitDoctorTeamUseCase {
  constructor(private readonly d: DoctorSalesDeps) {}

  async execute(actor: Actor, month: string): Promise<{ requestId: string; mrReports: number; autoApproved: boolean }> {
    if (actor.role !== 'FIELD') throw new StockRefusal(STOCK_CODES.managerOnly, 'Only a manager sends a team report.');
    await assertDoctorMonthOpen(this.d, actor, month, actor.id);
    const built = await buildDoctorTeam(this.d, actor.id, month);
    if (built.mrs.length === 0) throw new StockRefusal(STOCK_CODES.managerOnly, 'Only a manager with MRs below them sends a team report.');
    const existing = await this.d.teams.find(actor.id, month);
    if (existing && (existing.status === 'PENDING' || existing.status === 'APPROVED')) throw new StockRefusal(STOCK_CODES.secondaryLocked, `This month is ${existing.status === 'PENDING' ? 'waiting for approval' : 'approved'}. Withdraw it, or ask your manager to reopen it, before sending it again.`);
    if (built.approvedMrCount === 0) throw new StockRefusal(STOCK_CODES.secondaryNothingToSend, 'None of your MRs has an approved report for this month yet.');
    return this.d.transactions.run(async (ctx) => {
      const request = await this.d.approvals.submit({ kind: DOCTOR_SALES_KIND, recordId: teamReportRecordId(actor.id, month), submitterId: actor.id }, ctx);
      const autoApproved = request.status === 'APPROVED';
      await this.d.teams.save({ userId: actor.id, month, status: autoApproved ? 'APPROVED' : 'PENDING', requestId: request.id, lines: built.lines, sources: built.sources }, ctx);
      return { requestId: request.id, mrReports: built.approvedMrCount, autoApproved };
    });
  }
}

/** A manager's month: the sent snapshot, or the live sum before it is sent. */
export class ReadDoctorTeamUseCase {
  constructor(private readonly d: DoctorSalesDeps) {}

  async execute(actor: Actor, input: { userId: string; month: string }): Promise<DoctorSalesTeamDto> {
    await assertMayAct(this.d.users, actor, input.userId);
    const live = await buildDoctorTeam(this.d, input.userId, input.month);
    const saved = await this.d.teams.find(input.userId, input.month);
    const shown = saved && saved.status !== 'DRAFT' ? saved : null;
    const sources = shown ? shown.sources : live.sources;
    const rows = (shown ? shown.lines : live.lines).map((l) => ({ ...l, ptsPaise: l.qty ? Math.round(l.amountPaise / l.qty) : null }));
    const { doctors, totals } = await summarise(this.d, input.month, rows, await earlierThisYear(this.d, input.month, live.mrs.map((u) => u.id)));
    const status: DoctorSalesTeamDto['status'] = saved ? saved.status : 'NOT_SUBMITTED';
    return {
      userId: input.userId,
      month: input.month,
      status,
      dueDate: await dueDateOf(this.d.clock, input.month),
      mrCount: sources.length,
      approvedMrCount: sources.filter((s) => s.status === 'APPROVED').length,
      outOfDate: !!shown && signature(shown.sources) !== signature(live.sources),
      canSubmit: actor.id === input.userId && live.approvedMrCount > 0 && status !== 'PENDING' && status !== 'APPROVED',
      requestId: saved?.requestId ?? null,
      doctors,
      totals,
      sources: sources.map((s) => ({ mrUserId: s.mrUserId, name: s.name, employeeCode: s.employeeCode, status: s.status, qty: s.qty, amountPaise: s.amountPaise })),
    };
  }
}

/** The approval's effect, inside its own transaction. */
export function makeDoctorSalesStatusHandler(lines: DoctorSaleRepositoryPort, teams: DoctorTeamReportRepositoryPort): (change: { recordId: string; status: ApprovalStatus }, ctx: TransactionContext) => Promise<void> {
  return async ({ recordId, status }, ctx) => {
    const record = parseSecondaryRecord(recordId);
    if (!record) return;
    const who = { userId: record.userId, month: record.month };
    const move = status === 'APPROVED' || status === 'REJECTED' ? ({ from: ['PENDING'], to: status } as const) : status === 'WITHDRAWN' || status === 'REOPENED' ? ({ from: ['PENDING', 'APPROVED'], to: 'DRAFT' } as const) : null;
    if (!move) return;
    if (record.team) await teams.setStatus(who, move.from, move.to, ctx);
    else await lines.setStatus(who, move.from, move.to, ctx);
  };
}
