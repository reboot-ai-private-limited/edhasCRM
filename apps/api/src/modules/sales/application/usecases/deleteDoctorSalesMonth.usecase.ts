import { logger } from '@/shared/logging/logger.js';
import { assertFinancialYearOpen } from '@/shared/time/financialYearClose.js';
import type { SecondaryFileStoragePort } from '../../domain/proofStorage.port.js';
import { STOCK_CODES, StockRefusal } from '../../domain/stockRefusal.js';
import type { Actor } from '../outletAccess.js';
import { DOCTOR_SALES_KIND, type DoctorSalesDeps } from './doctorSales.usecase.js';
import { mrReportRecordId, teamReportRecordId } from './secondaryApproval.js';

/**
 * Admin deletes one employee's month of doctor-wise sales (2026-12-15): the doctor lines, the manager team snapshot if they are a manager, the
 * approval request of each (with its history) and the month's proof files (the stored files too), so they can enter and send the month again.
 * Secondary sales files and figures stay. The month must have started and its financial year be open; Admin has no deadline. The old figures go
 * to the log, as there is no audit table.
 */
export class DeleteDoctorSalesMonthUseCase {
  constructor(
    private readonly d: DoctorSalesDeps,
    private readonly storage: SecondaryFileStoragePort,
  ) {}

  /** What a delete would remove, for the confirmation. */
  async preview(actor: Actor, input: { userId: string; month: string }): Promise<{ doctors: number; lines: number; files: number; requestWaiting: boolean }> {
    assertAdmin(actor);
    const rows = await this.d.lines.listByUser(input.userId, input.month);
    const files = await this.d.files.list(input.userId, input.month, 'DOCTOR');
    const requests = await this.requestsOf(input);
    return { doctors: new Set(rows.map((r) => r.doctorId)).size, lines: rows.length, files: files.length, requestWaiting: requests.some((r) => r.status === 'SUBMITTED' || r.status === 'MANAGER_APPROVED') };
  }

  async execute(actor: Actor, input: { userId: string; month: string }): Promise<{ doctors: number; lines: number; files: number; requestRemoved: boolean }> {
    assertAdmin(actor);
    if (input.month > (await this.d.clock.today()).slice(0, 7)) throw new StockRefusal(STOCK_CODES.monthNotStarted, `${input.month} has not started yet.`);
    await assertFinancialYearOpen(this.d.config, `${input.month}-01`, 'This month');
    const before = await this.d.lines.listByUser(input.userId, input.month);
    const files = await this.d.files.list(input.userId, input.month, 'DOCTOR');
    const requests = await this.requestsOf(input);
    await this.d.transactions.run(async (ctx) => {
      await this.d.lines.deleteByUser(input.userId, input.month, ctx);
      await this.d.teams.deleteByUser(input.userId, input.month, ctx);
      await this.d.approvals.deleteForRecord(DOCTOR_SALES_KIND, mrReportRecordId(input.userId, input.month), ctx);
      await this.d.approvals.deleteForRecord(DOCTOR_SALES_KIND, teamReportRecordId(input.userId, input.month), ctx);
    });
    // The files go after the figures: a failure leaves a file with no figures, which Admin can delete again, never figures that lost their proof.
    for (const f of files) {
      await this.d.files.remove(f.id);
      await this.storage.remove(f.publicId).catch((e: unknown) => logger.error({ err: e, publicId: f.publicId }, 'could not remove a doctor sales file from storage'));
    }
    logger.info(
      { audit: 'doctorsales.month_deleted', by: actor.id, userId: input.userId, month: input.month, requests: requests.map((r) => ({ id: r.id, recordId: r.recordId, status: r.status })), lines: before.map((r) => ({ doctorId: r.doctorId, productId: r.productId, qty: r.qty, ptsPaise: r.ptsPaise, status: r.status })), files: files.map((f) => f.fileName) },
      'an Admin deleted a month of doctor-wise sales',
    );
    return { doctors: new Set(before.map((r) => r.doctorId)).size, lines: before.length, files: files.length, requestRemoved: requests.length > 0 };
  }

  private async requestsOf(input: { userId: string; month: string }) {
    const found = await Promise.all([mrReportRecordId(input.userId, input.month), teamReportRecordId(input.userId, input.month)].map((id) => this.d.approvals.getForRecord(DOCTOR_SALES_KIND, id)));
    return found.flatMap((r) => (r ? [r] : []));
  }
}

function assertAdmin(actor: Actor): void {
  if (actor.role !== 'ADMIN') throw new StockRefusal(STOCK_CODES.adminOnly, 'Only an Admin can delete a month of doctor-wise sales.');
}
