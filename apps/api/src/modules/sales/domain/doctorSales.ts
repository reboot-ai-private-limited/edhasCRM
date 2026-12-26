import type { TransactionContext } from '@/shared/db/transaction.port.js';
import type { StockStatus } from './monthlyStock.entity.js';

/** Units of one product an MR sold through one doctor in a month (decision-log 2026-12-08). */
export interface DoctorSaleLine {
  userId: string;
  doctorId: string;
  productId: string;
  month: string;
  qty: number;
  /** PTS per unit, frozen when the month is sent; `null` before that, or for a product with none. */
  ptsPaise: number | null;
  status: StockStatus;
  managerEdit?: { by: string; at: Date; reason: string; originalQty: number } | undefined;
}
export interface DoctorSaleInput {
  doctorId: string;
  productId: string;
  qty: number;
}
export type DoctorSaleEdit = DoctorSaleInput & { managerEdit: NonNullable<DoctorSaleLine['managerEdit']> };

export interface DoctorSaleRepositoryPort {
  /** The MR's month becomes exactly these lines, as drafts: a doctor left out is removed. */
  replaceMonth(userId: string, month: string, lines: readonly DoctorSaleInput[], ctx?: TransactionContext): Promise<void>;
  listByUser(userId: string, month: string): Promise<DoctorSaleLine[]>;
  /** Approved lines only unless `statuses` says otherwise. */
  listRange(filter: { fromMonth: string; toMonth: string; userIds?: string[]; doctorId?: string; statuses?: readonly StockStatus[] }): Promise<DoctorSaleLine[]>;
  setStatus(filter: { userId: string; month: string }, from: readonly StockStatus[], to: StockStatus, ctx?: TransactionContext): Promise<number>;
  /** Writes the PTS each product has now onto the month's lines. */
  freezePrices(userId: string, month: string, ptsByProduct: ReadonlyMap<string, number | null>, ctx?: TransactionContext): Promise<void>;
  /** Changes pending and approved lines (who may change an approved one is the use case's rule); returns how many changed. */
  applyEdits(userId: string, month: string, edits: readonly DoctorSaleEdit[], ctx?: TransactionContext): Promise<number>;
  /** Adds lines the MR never sent (Admin's correction), each already priced and marked as corrected. */
  addLines(userId: string, month: string, lines: ReadonlyArray<DoctorSaleEdit & { status: StockStatus; ptsPaise: number | null }>, ctx?: TransactionContext): Promise<void>;
  /** Every line of the month, whatever its status; returns how many went. */
  deleteByUser(userId: string, month: string, ctx?: TransactionContext): Promise<number>;
}

export interface DoctorTeamLine {
  doctorId: string;
  productId: string;
  qty: number;
  amountPaise: number;
}
export interface DoctorTeamSource {
  recordId: string;
  requestId: string | null;
  cycle: number;
  status: string;
  decidedAt: Date | null;
  mrUserId: string;
  name: string;
  employeeCode: string;
  qty: number;
  amountPaise: number;
}
/** A manager's sent month: the sums as they were then. */
export interface DoctorTeamReport {
  userId: string;
  month: string;
  status: StockStatus;
  requestId: string;
  lines: DoctorTeamLine[];
  sources: DoctorTeamSource[];
}
export interface DoctorTeamReportRepositoryPort {
  find(userId: string, month: string): Promise<DoctorTeamReport | null>;
  save(report: DoctorTeamReport, ctx?: TransactionContext): Promise<void>;
  setStatus(filter: { userId: string; month: string }, from: readonly StockStatus[], to: StockStatus, ctx?: TransactionContext): Promise<void>;
  deleteByUser(userId: string, month: string, ctx?: TransactionContext): Promise<number>;
}

/** Sales' view of doctors: what Field Master Data and Territory say about one, and whether it is the MR's. */
export interface DoctorDirectoryPort {
  describe(doctorId: string): Promise<{ name: string; specialty: string; clinicName: string | null; area: string }>;
  isMine(userId: string, doctorId: string): Promise<boolean>;
  /** The ids of the doctors the MR holds now. */
  listMine(userId: string): Promise<string[]>;
}
/** Money spent on doctors, by the month it counts in. */
export interface DoctorCostPort {
  list(doctorIds: string[]): Promise<Array<{ doctorId: string; month: string; servicesPaise: number; giftsPaise: number }>>;
}
